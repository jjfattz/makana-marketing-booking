import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testPlatform } from '@makana/platform';
import { sampleTours, sampleCategories } from '@makana/core';
import { zipTheme, blankTheme } from '@makana/themes';
import { createApi, userForEmail, P } from '../src/app.ts';
import { createAuth } from '../../auth/src/app.ts';
import { createEdge } from '../../edge/src/app.ts';

const p = testPlatform(mkdtempSync(join(tmpdir(), 'makana-api-')));
const api = createApi(p, { origins: ['http://dash.test'] });
const auth = createAuth(p, { secret: 'test-code-secret', limits: { email: 50, ip: 500 } });
const edge = createEdge(p, { cacheMs: 0 });

let staffToken = '';
let ownerToken = '';
let accountId = '';
let siteId = '';
let themeId = '';

async function call(method: string, path: string, token: string, body?: unknown, raw?: { type: string; data: Uint8Array | string }) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, origin: 'http://dash.test' };
  let b: RequestInit['body'];
  if (raw) {
    headers['content-type'] = raw.type;
    b = raw.data as RequestInit['body'];
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    b = JSON.stringify(body);
  }
  const res = await api.request(path, { method, headers, body: b });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, res };
}

async function signIn(email: string): Promise<string> {
  const start = await auth.request('/v1/auth/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  assert.equal(start.status, 200);
  const mail = p.mailer.sent.filter((m) => m.to === email).at(-1);
  assert.ok(mail, `no code mailed to ${email}`);
  const code = /(\d{6})/.exec(mail.subject)![1];
  const res = await auth.request('/v1/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code }) });
  const j: any = await res.json();
  assert.equal(res.status, 200, JSON.stringify(j));
  assert.equal(j.kind, 'session');
  return j.token;
}

before(async () => {
  const staff = await userForEmail(p, 'staff@makana.example', 'Staff');
  await p.db.update(P.user(staff.id), { staff: true });
  staffToken = await signIn('staff@makana.example');
});

test('behind API Gateway the caller\'s token arrives in X-Forwarded-Authorization', async () => {
  const res = await api.request('/v1/me', { headers: { authorization: 'Bearer gateway-identity-token', 'x-forwarded-authorization': `Bearer ${staffToken}` } });
  assert.equal(res.status, 200);
  const forged = await api.request('/v1/me', { headers: { 'x-forwarded-authorization': 'Bearer not-a-real-token' } });
  assert.equal(forged.status, 401);
});

test('sign-in codes: unknown emails get no code, wrong codes count down, codes are single use', async () => {
  const before = p.mailer.sent.length;
  const r = await auth.request('/v1/auth/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'nobody@example.com' }) });
  assert.equal(r.status, 200);
  assert.equal(p.mailer.sent.length, before, 'no email for unknown addresses');

  await auth.request('/v1/auth/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'staff@makana.example' }) });
  const code = /(\d{6})/.exec(p.mailer.sent.at(-1)!.subject)![1];
  const wrong = code === '000000' ? '111111' : '000000';
  const bad = await auth.request('/v1/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'staff@makana.example', code: wrong }) });
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as any).error.message, /4 tries left/);
  const ok = await auth.request('/v1/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'staff@makana.example', code }) });
  assert.equal(ok.status, 200);
  const again = await auth.request('/v1/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'staff@makana.example', code }) });
  assert.equal(again.status, 400);
});

test('requests need a valid token', async () => {
  assert.equal((await call('GET', '/v1/me', '')).status, 401);
  assert.equal((await call('GET', '/v1/me', 'nonsense.token.here')).status, 401);
});

test('staff create an account; the owner signs in and sees it', async () => {
  const r = await call('POST', '/v1/hq/accounts', staffToken, { name: 'Kai Ocean Adventures', handle: 'kai-ocean', ownerEmail: 'leilani@kaiocean.example', ownerName: 'Leilani Kahale' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  accountId = r.json.id;
  ownerToken = await signIn('leilani@kaiocean.example');
  const me = await call('GET', '/v1/me', ownerToken);
  assert.equal(me.json.accounts[0].id, accountId);
  assert.equal(me.json.accounts[0].role, 'owner');
  const member = await p.db.get<any>(P.member(accountId, me.json.user.id));
  assert.equal(member.status, 'active', 'first sign-in activates the invite');
  // HQ's Accounts page: the status words its pills check, the Created column, the owner's last sign-in, search by domain.
  const row = (await call('GET', '/v1/hq/accounts', staffToken)).json.find((a: any) => a.id === accountId);
  assert.equal(row.status, 'Onboarding');
  assert.equal(row.stripe, 'Pending', 'provisioning made the Express account; the owner hasn’t finished onboarding');
  assert.equal(row.createdAt, r.json.createdAt);
  assert.equal(row.owner, 'Leilani Kahale');
  assert.ok(row.ownerSignInAt, 'the owner just signed in');
  assert.equal(row.suspended, false);
  assert.deepEqual(row.stripeDue, []);
  assert.ok(Array.isArray(row.domains));
  // Suspending shows as Suspended and locks the team out; reactivating undoes it.
  assert.equal((await call('PATCH', `/v1/hq/accounts/${accountId}`, staffToken, { status: 'suspended', note: 'Terms of service' })).status, 200);
  const sus = (await call('GET', '/v1/hq/accounts', staffToken)).json.find((a: any) => a.id === accountId);
  assert.equal(sus.status, 'Suspended');
  assert.equal(sus.suspended, true);
  assert.equal((await call('GET', `/v1/accounts/${accountId}/tours`, ownerToken)).status, 403);
  assert.equal((await call('PATCH', `/v1/hq/accounts/${accountId}`, staffToken, { status: 'active' })).status, 200);
  assert.equal((await call('GET', `/v1/accounts/${accountId}/tours`, ownerToken)).status, 200);
  // Non-staff can't create accounts.
  assert.equal((await call('POST', '/v1/hq/accounts', ownerToken, { name: 'X', ownerEmail: 'x@example.com' })).status, 403);
});

test('tours and categories: create, unique slugs, sanitized descriptions', async () => {
  const cats = sampleCategories('http://content.test/sample');
  for (const c of cats.slice(0, 3)) {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = c;
    const r = await call('POST', `/v1/accounts/${accountId}/categories`, ownerToken, { ...rest });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  }
  const list = await call('GET', `/v1/accounts/${accountId}/categories`, ownerToken);
  const snorkel = list.json.find((c: any) => c.slug === 'snorkel-tours');
  const sailing = list.json.find((c: any) => c.slug === 'sailing-tours');
  for (const t of sampleTours('http://content.test/sample').slice(0, 4)) {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = t;
    const categoryIds = t.categoryIds.includes('snorkel') ? [snorkel.id] : t.categoryIds.includes('sailing') ? [sailing.id] : [];
    const r = await call('POST', `/v1/accounts/${accountId}/tours`, ownerToken, { ...rest, categoryIds, description: rest.description + '<script>alert(1)</script><a href="javascript:x">bad</a>' });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.doesNotMatch(r.json.description, /script|javascript/);
  }
  const dup = await call('POST', `/v1/accounts/${accountId}/tours`, ownerToken, { name: 'Sunset Sail & Mai Tai Cruise' });
  assert.equal(dup.json.slug, 'sunset-sail-mai-tai-cruise-2');
  const bad = await call('POST', `/v1/accounts/${accountId}/tours`, ownerToken, { name: '' });
  assert.equal(bad.status, 400);
  await call('DELETE', `/v1/accounts/${accountId}/tours/${dup.json.id}`, ownerToken);
});

test('creating a site installs Harbor with pages and menus', async () => {
  const r = await call('POST', `/v1/accounts/${accountId}/sites`, ownerToken, { name: 'Kai Ocean Adventures' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  siteId = r.json.id;
  assert.equal(r.json.handle, 'kai-ocean-adventures');
  assert.equal(r.json.url, 'http://kai-ocean-adventures.localhost:8787');
  themeId = r.json.mainThemeId;
  const pages = await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/pages`, ownerToken);
  assert.deepEqual(pages.json.map((x: any) => x.path), ['/', '/404', '/about', '/cart', '/tours']);
  const themes = await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/themes`, ownerToken);
  assert.equal(themes.json[0].name, 'Harbor');
  assert.equal(themes.json[0].role, 'main');
});

test('visual editor: load, render with unsaved changes, save a template', async () => {
  const base = `/v1/accounts/${accountId}/sites/${siteId}/themes/${themeId}`;
  const ed = await call('GET', `${base}/editor`, ownerToken);
  assert.equal(ed.status, 200);
  assert.ok(ed.json.sections.hero.settings.length > 3);
  assert.ok(ed.json.templates.includes('tour'));
  assert.ok(ed.json.groups['header-group']);

  const tpl = await call('GET', `${base}/template?name=index`, ownerToken);
  assert.equal(tpl.json.file, 'templates/index.json');
  const json = tpl.json.json;
  json.sections.hero.settings.heading = 'Sail with {{ site.name }}';

  const render = await call('POST', `${base}/render`, ownerToken, { template: 'index', templateJson: json });
  assert.equal(render.status, 200, JSON.stringify(render.json).slice(0, 300));
  assert.deepEqual(render.json.issues, []);
  assert.match(render.json.html, /Sail with Kai Ocean Adventures/);
  assert.match(render.json.html, /data-section-id="hero"/);
  assert.match(render.json.html, /theme-assets\/[^/]+\/assets\/theme.css/);

  const tour = await call('POST', `${base}/render`, ownerToken, { template: 'tour' });
  assert.equal(tour.status, 200);
  assert.match(tour.json.html, /tour-hero__title/);

  const saved = await call('PUT', `${base}/template?name=index`, ownerToken, { json, rev: tpl.json.rev });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  const stale = await call('PUT', `${base}/template?name=index`, ownerToken, { json, rev: tpl.json.rev });
  assert.equal(stale.status, 409, 'a save from an older revision is refused');
  const bad = await call('PUT', `${base}/template?name=index`, ownerToken, { json: { sections: {}, order: ['nope'] } });
  assert.equal(bad.status, 422);

  // A template variant (e.g. tour.private-charter) inherits until saved.
  const variant = await call('GET', `${base}/template?name=tour.private-charter`, ownerToken);
  assert.equal(variant.json.inherited, true);
  assert.equal(variant.json.file, 'templates/tour.json');
});

test('code editor: customize one file, see it marked, compare, history and revert', async () => {
  const base = `/v1/accounts/${accountId}/sites/${siteId}/themes/${themeId}`;
  const f = await call('GET', `${base}/file?path=sections/hero.liquid`, ownerToken);
  assert.equal(f.json.state, 'base');
  const edited = f.json.content.replace('<h1 class="hero__title">', '<h1 class="hero__title hero__title--wave">');
  const save = await call('PUT', `${base}/file?path=sections/hero.liquid`, ownerToken, { content: edited });
  assert.equal(save.status, 200, JSON.stringify(save.json));
  assert.equal(save.json.state, 'custom');
  const again = await call('GET', `${base}/file?path=sections/hero.liquid`, ownerToken);
  assert.equal(again.json.state, 'custom');
  assert.ok(again.json.base.includes('<h1 class="hero__title">'), 'the original is returned for comparing');

  const broken = await call('PUT', `${base}/file?path=sections/hero.liquid`, ownerToken, { content: '{% if %}' });
  assert.equal(broken.status, 422, 'Liquid syntax errors are refused');
  const badJson = await call('PUT', `${base}/file?path=config/settings_data.json`, ownerToken, { content: '{ nope' });
  assert.equal(badJson.status, 422);

  const added = await call('PUT', `${base}/file?path=snippets/promo.liquid`, ownerToken, { content: '<p>Promo</p>' });
  assert.equal(added.json.state, 'added');
  assert.equal((await call('PUT', `${base}/file?path=sections/x.css`, ownerToken, { content: 'x' })).status, 400);

  const list = await call('GET', `${base}/files`, ownerToken);
  const states = Object.fromEntries(list.json.files.map((x: any) => [x.path, x.state]));
  assert.equal(states['sections/hero.liquid'], 'custom');
  assert.equal(states['snippets/promo.liquid'], 'added');
  assert.equal(states['sections/faq.liquid'], 'base');

  const hist = await call('GET', `${base}/file-history?path=sections/hero.liquid`, ownerToken);
  assert.equal(hist.json.length, 1);
  assert.equal(hist.json[0].current, true);

  const rendered = await call('POST', `${base}/render`, ownerToken, { template: 'index' });
  assert.match(rendered.json.html, /hero__title--wave/);

  assert.equal((await call('DELETE', `${base}/file?path=sections/hero.liquid&mode=revert`, ownerToken)).status, 200);
  assert.equal((await call('GET', `${base}/file?path=sections/hero.liquid`, ownerToken)).json.state, 'base');
  assert.equal((await call('DELETE', `${base}/file?path=snippets/promo.liquid&mode=delete`, ownerToken)).status, 200);
  assert.equal((await call('GET', `${base}/file?path=snippets/promo.liquid`, ownerToken)).status, 404);
});

test('new page from a preset gets its own template and opens in the editor', async () => {
  const r = await call('POST', `/v1/accounts/${accountId}/sites/${siteId}/pages`, ownerToken, { title: 'Private events', preset: 'landing', status: 'published' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.path, '/private-events');
  assert.equal(r.json.template, 'page.private-events');
  const tpl = await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/themes/${themeId}/template?name=page.private-events`, ownerToken);
  assert.equal(tpl.json.inherited, false);
  assert.equal(tpl.json.json.order.length, 5);
  const clash = await call('POST', `/v1/accounts/${accountId}/sites/${siteId}/pages`, ownerToken, { title: 'Private events' });
  assert.equal(clash.status, 409);
  // Moving the page adds a redirect.
  const moved = await call('PATCH', `/v1/accounts/${accountId}/sites/${siteId}/pages/${r.json.id}`, ownerToken, { path: '/events' });
  assert.equal(moved.status, 200);
  const rds = await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/redirects`, ownerToken);
  assert.ok(rds.json.some((x: any) => x.from === '/private-events' && x.to === '/events'));
  const home = (await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/pages`, ownerToken)).json.find((x: any) => x.path === '/');
  assert.equal((await call('DELETE', `/v1/accounts/${accountId}/sites/${siteId}/pages/${home.id}`, ownerToken)).status, 400);
});

test('publish builds the site and the edge serves it by host', async () => {
  const d = await call('POST', `/v1/accounts/${accountId}/sites/${siteId}/publish`, ownerToken);
  assert.equal(d.status, 200, JSON.stringify(d.json).slice(0, 500));
  assert.equal(d.json.status, 'live');
  assert.equal(d.json.version, 1);
  assert.ok(d.json.pages > 5, 'the deploy counts its pages');
  // The Websites cards: the theme's look and the live build's page count.
  const card = (await call('GET', `/v1/accounts/${accountId}/sites`, ownerToken)).json.find((x: any) => x.id === siteId);
  assert.deepEqual(card.preview, { brand: '#0f3b4c', accent: '#ff7a59', scene: 'sunset', image: null });
  assert.equal(card.pages, d.json.pages);
  const host = 'kai-ocean-adventures.localhost:8787';
  const get = (path: string) => edge.request(`http://${host}${path}`, { headers: { host } });
  const home = await get('/');
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /Sail with Kai Ocean Adventures/);
  assert.match(html, /\/assets\/theme.css\?v=1/);
  const tour = await get('/tours/turtle-canyon-snorkel');
  assert.equal(tour.status, 200);
  const tourHtml = await tour.text();
  assert.match(tourHtml, /Turtle Canyon Snorkel/);
  // The booking components load on every page, with the account and site they book for.
  assert.match(tourHtml, new RegExp(`<script src="http://api.test/v1/embed.js\\?account=${accountId}&amp;site=${siteId}" async></script>`));
  assert.match(tourHtml, /<makana-calendar tour="[\w-]+" label="Check availability">/);
  assert.equal((await get('/assets/theme.css')).headers.get('content-type'), 'text/css; charset=utf-8');
  const missing = await get('/nope');
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /couldn&#39;t find that page|couldn't find that page/);
  const redirect = await get('/private-events');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), '/events');
  assert.equal((await get('/events/')).status, 301, 'trailing slashes redirect');
  assert.equal((await get('/events')).status, 200);
  assert.equal((await get('/_makana/redirects.json')).status, 404);
  const nobody = await edge.request('http://other.localhost/', { headers: { host: 'other.localhost' } });
  assert.equal(nobody.status, 404);

  // Changing a tour's slug keeps the old address working.
  const tours = await call('GET', `/v1/accounts/${accountId}/tours`, ownerToken);
  const turtle = tours.json.find((t: any) => t.slug === 'turtle-canyon-snorkel');
  await call('PATCH', `/v1/accounts/${accountId}/tours/${turtle.id}`, ownerToken, { slug: 'turtle-snorkel' });
  await call('POST', `/v1/accounts/${accountId}/sites/${siteId}/publish`, ownerToken);
  const old = await get('/tours/turtle-canyon-snorkel');
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('location'), '/tours/turtle-snorkel');
  const deploys = await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/deploys`, ownerToken);
  assert.deepEqual(deploys.json.map((x: any) => x.status), ['live', 'superseded']);
});

test('analytics IDs: checked, saved per site and added to the published pages (#17)', async () => {
  const S = `/v1/accounts/${accountId}/sites/${siteId}`;
  const bad = await call('PATCH', S, ownerToken, { analytics: { ga4: 'UA-12345-1', metaPixel: '' } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error.message, /G-8K2XQ7R1PD/);
  assert.equal((await call('PATCH', S, ownerToken, { analytics: { ga4: '', metaPixel: 'fb-123' } })).status, 400);
  const ok = await call('PATCH', S, ownerToken, { analytics: { ga4: ' g-8k2xq7r1pd ', metaPixel: '1234567890123456' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.deepEqual(ok.json.analytics, { ga4: 'G-8K2XQ7R1PD', metaPixel: '1234567890123456' }, 'trimmed, and GA4 in capitals');
  assert.deepEqual((await call('GET', S, ownerToken)).json.analytics, ok.json.analytics);

  // They reach the live site when it's published.
  const host = 'kai-ocean-adventures.localhost:8787';
  const get = async (path: string) => (await edge.request(`http://${host}${path}`, { headers: { host } })).text();
  assert.doesNotMatch(await get('/'), /googletagmanager/, 'not before publishing');
  assert.equal((await call('POST', `${S}/publish`, ownerToken)).status, 200);
  for (const path of ['/', '/tours/turtle-snorkel', '/nope']) {
    const html = await get(path);
    assert.match(html, /gtag\/js\?id=G-8K2XQ7R1PD/, path);
    assert.match(html, /fbq\('init','1234567890123456'\)/, path);
  }

  // Clearing them takes them off at the next publish.
  await call('PATCH', S, ownerToken, { analytics: { ga4: '', metaPixel: '' } });
  await call('POST', `${S}/publish`, ownerToken);
  assert.doesNotMatch(await get('/'), /googletagmanager|fbevents/);
});

test('theme library: upload a .zip, check it, preview link, publish it, delete the old one', async () => {
  const files = [...blankTheme()].map(([path, data]) => ({ path: `my-theme/${path}`, data }));
  files.push({ path: 'my-theme/sections/bad.liquid', data: '{% if %}' });
  const up = await call('POST', `/v1/accounts/${accountId}/sites/${siteId}/themes/upload?name=Studio`, ownerToken, undefined, { type: 'application/zip', data: zipTheme(files) });
  assert.equal(up.status, 201, JSON.stringify(up.json));
  assert.equal(up.json.theme.role, 'unpublished');
  assert.ok(up.json.issues.some((i: any) => i.severity === 'error' && i.file === 'sections/bad.liquid'));
  const t = up.json.theme.id;
  const base = `/v1/accounts/${accountId}/sites/${siteId}/themes/${t}`;
  const blocked = await call('POST', `${base}/publish`, ownerToken);
  assert.equal(blocked.status, 422, 'errors block publishing');
  assert.equal((await call('DELETE', `${base}/file?path=sections/bad.liquid&mode=delete`, ownerToken)).status, 200);

  const link = await call('POST', `${base}/preview-link`, ownerToken);
  const url = new URL(link.json.url);
  const prev = await api.request(url.pathname);
  assert.equal(prev.status, 200);
  const prevHtml = await prev.text();
  assert.match(prevHtml, /Preview · Studio · not live/);
  assert.match(prevHtml, /Welcome/);
  const asset = /href="(http:\/\/api.test\/v1\/theme-assets\/[^"]+)"/.exec(prevHtml)![1];
  const css = await api.request(new URL(asset).pathname);
  assert.equal(css.status, 200);
  assert.match(await css.text(), /font: 16px/);

  const pub = await call('POST', `${base}/publish`, ownerToken);
  assert.equal(pub.status, 200, JSON.stringify(pub.json).slice(0, 400));
  const themes = await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/themes`, ownerToken);
  assert.equal(themes.json.find((x: any) => x.id === t).role, 'main');
  assert.equal(themes.json.find((x: any) => x.id === themeId).role, 'unpublished');
  const copy = await call('POST', `/v1/accounts/${accountId}/sites/${siteId}/themes`, ownerToken, { from: 'copy', themeId });
  assert.equal(copy.status, 201);
  assert.equal(copy.json.name, 'Copy of Harbor');
  assert.equal((await call('DELETE', `/v1/accounts/${accountId}/sites/${siteId}/themes/${t}`, ownerToken)).status, 400, "the live theme can't be deleted");
  assert.equal((await call('POST', `/v1/accounts/${accountId}/sites/${siteId}/themes/${themeId}/publish`, ownerToken)).status, 200);
  assert.equal((await call('DELETE', `/v1/accounts/${accountId}/sites/${siteId}/themes/${t}`, ownerToken)).status, 200);
  const zip = await call('GET', `/v1/accounts/${accountId}/sites/${siteId}/themes/${themeId}/download`, ownerToken);
  assert.equal(zip.res.headers.get('content-type'), 'application/zip');
});

test('roles: a designer edits themes but not tours; a guide sees neither', async () => {
  for (const [email, role] of [['dana@kaiocean.example', 'designer'], ['malia@kaiocean.example', 'guide']]) {
    const r = await call('POST', `/v1/accounts/${accountId}/members`, ownerToken, { email, role });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  }
  const designer = await signIn('dana@kaiocean.example');
  const guide = await signIn('malia@kaiocean.example');
  const base = `/v1/accounts/${accountId}/sites/${siteId}/themes/${themeId}`;
  assert.equal((await call('GET', `${base}/editor`, designer)).status, 200);
  assert.equal((await call('PUT', `${base}/file?path=assets/custom.css`, designer, { content: 'body{}' })).status, 200);
  assert.equal((await call('POST', `/v1/accounts/${accountId}/tours`, designer, { name: 'Nope' })).status, 403);
  assert.equal((await call('GET', `${base}/editor`, guide)).status, 403);
  assert.equal((await call('GET', `/v1/accounts/${accountId}/tours`, guide)).status, 200);
  // Another account's data is out of reach.
  const other = await call('POST', '/v1/hq/accounts', staffToken, { name: 'Other Co', ownerEmail: 'o@other.example' });
  assert.equal((await call('GET', `/v1/accounts/${other.json.id}/tours`, ownerToken)).status, 403);
  // Staff can open any account.
  assert.equal((await call('GET', `/v1/accounts/${accountId}/tours`, staffToken)).status, 200);
});

test('media uploads accept images and refuse scripted SVGs', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000030806000000', 'hex');
  const ok = await call('POST', `/v1/accounts/${accountId}/media?filename=boat.png`, ownerToken, undefined, { type: 'image/png', data: png });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.width, 2);
  assert.equal(ok.json.height, 3);
  assert.ok(await p.content.get(ok.json.key));
  const evil = await call('POST', `/v1/accounts/${accountId}/media?filename=x.svg`, ownerToken, undefined, { type: 'image/svg+xml', data: '<svg onload="alert(1)"></svg>' });
  assert.equal(evil.status, 400);
  const txt = await call('POST', `/v1/accounts/${accountId}/media?filename=x.txt`, ownerToken, undefined, { type: 'text/plain', data: 'hi' });
  assert.equal(txt.status, 400);
});

test('forms from published sites are stored and rate limited', async () => {
  const path = `/v1/forms/${accountId}/${siteId}/newsletter`;
  const ok = await api.request(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '9.9.9.9' }, body: 'form_type=newsletter&email=guest%40example.com' });
  assert.equal(ok.status, 201);
  const subs = await p.db.list<any>(`accounts/${accountId}/formSubmissions`);
  assert.equal(subs[0].fields.email, 'guest@example.com');
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await api.request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9' }, body: JSON.stringify({ email: 'a@b.co' }) })).status;
  assert.equal(last, 429);
});


test('support tickets: help requests, numbering, replies, internal notes and HQ tickets', async () => {
  const before = p.mailer.sent.length;
  const help = await call('POST', `/v1/accounts/${accountId}/help`, ownerToken, { subject: 'Payouts look late', message: 'Our payout is two days late.' });
  assert.equal(help.status, 200, JSON.stringify(help.json));
  // Tickets opened at the same moment still get their own numbers.
  const many = await Promise.all([1, 2, 3, 4].map((i) => call('POST', `/v1/accounts/${accountId}/help`, ownerToken, { subject: `Question ${i}`, message: 'Hi' })));
  assert.equal(new Set(many.map((r) => r.json.ticket)).size, 4);
  assert.equal((await call('GET', '/v1/hq/tickets', ownerToken)).status, 403);
  const list = (await call('GET', '/v1/hq/tickets', staffToken)).json as any[];
  const t = list.find((x) => x.id === help.json.ticket);
  assert.equal(t.email, 'leilani@kaiocean.example');
  assert.equal(t.status, 'open');
  assert.deepEqual([t.messages[0].by, t.messages[0].staff], ['Leilani Kahale (owner)', false]);
  assert.ok(list[0].number > list.at(-1).number, 'newest first');

  const note = await call('POST', `/v1/hq/tickets/${t.id}/reply`, staffToken, { text: '/note Checked Stripe: payout in transit.' });
  assert.equal(note.json.messages.at(-1).internal, true);
  assert.equal(note.json.messages.at(-1).text, 'Checked Stripe: payout in transit.');
  assert.equal(note.json.status, 'open');
  assert.equal(note.json.emailed, '');
  assert.equal(p.mailer.sent.length, before, 'internal notes send nothing');
  assert.equal((await call('POST', `/v1/hq/tickets/${t.id}/reply`, staffToken, { text: '/note' })).status, 400);

  const reply = await call('POST', `/v1/hq/tickets/${t.id}/reply`, staffToken, { text: 'It arrives tomorrow.' });
  assert.equal(reply.json.status, 'waiting');
  assert.equal(reply.json.emailed, 'leilani@kaiocean.example');
  assert.deepEqual(reply.json.messages.at(-1).staff, true);
  const mail = p.mailer.sent.at(-1)!;
  assert.equal(mail.to, 'leilani@kaiocean.example');
  assert.match(mail.subject, new RegExp(`^Re: \\[${t.id}\\] Payouts look late$`));

  const solved = await call('PATCH', `/v1/hq/tickets/${t.id}`, staffToken, { status: 'solved', assignee: 'Staff' });
  assert.deepEqual([solved.json.status, solved.json.assignee], ['solved', 'Staff']);
  assert.ok((await call('GET', '/v1/hq/staff', staffToken)).json.some((s: any) => s.email === 'staff@makana.example'));

  const made = await call('POST', '/v1/hq/tickets', staffToken, { accountId, subject: 'Your domain needs a DNS change', priority: 'high', assignee: 'Staff', details: 'Add the CNAME record we sent.', email: true });
  assert.equal(made.status, 201);
  assert.equal(made.json.number, Math.max(...many.map((r) => Number(r.json.ticket.slice(2)))) + 1);
  assert.equal(made.json.emailed, 'leilani@kaiocean.example');
  assert.equal(made.json.messages[0].staff, true);
  assert.equal(p.mailer.sent.at(-1)!.subject, `[${made.json.id}] Your domain needs a DNS change`);

  const log = ((await call('GET', '/v1/hq/audit?q=ticket', staffToken)).json as any[]).map((x) => x.what);
  // Entries made in the same millisecond can come back in any order.
  assert.deepEqual(log.slice(0, 4).sort(), [
    `Opened ticket ${made.json.id} · Kai Ocean Adventures`,
    `Ticket ${t.id} · Kai Ocean Adventures · solved · assigned to Staff`,
    `Replied to ticket ${t.id} · Kai Ocean Adventures`,
    `Internal note on ticket ${t.id} · Kai Ocean Adventures`
  ].sort(), 'HQ’s audit log records each staff action on a ticket');
});

test('support sessions: start, keep alive, end, and end when idle, all logged', async () => {
  const hqLog = async () => ((await call('GET', '/v1/hq/audit', staffToken)).json as any[]).map((x) => x.what);
  await call('POST', '/v1/hq/support/end', staffToken);
  assert.deepEqual((await call('GET', '/v1/hq/support/sessions', staffToken)).json, []);
  // Opening the account at all starts a session, not only HQ's button.
  assert.equal((await call('GET', `/v1/accounts/${accountId}/tours`, staffToken)).status, 200);
  const [s] = (await call('GET', '/v1/hq/support/sessions', staffToken)).json;
  assert.equal(s.accountId, accountId);
  assert.equal(s.accountName, 'Kai Ocean Adventures');
  const audit = (await call('GET', `/v1/accounts/${accountId}/audit`, ownerToken)).json as any[];
  assert.ok(audit.some((x) => x.what === 'Viewed account in support mode' && x.who.endsWith('(Makana support)')));
  // HQ's button on the same account keeps the session.
  assert.equal((await call('POST', `/v1/hq/accounts/${accountId}/support`, staffToken)).json.startedAt, s.startedAt);
  // Members aren't in support mode.
  await call('GET', `/v1/accounts/${accountId}/tours`, ownerToken);
  assert.equal((await call('GET', '/v1/hq/support/sessions', staffToken)).json.length, 1);

  assert.deepEqual((await call('POST', '/v1/hq/support/end', staffToken)).json, { ended: true });
  assert.deepEqual((await call('GET', '/v1/hq/support/sessions', staffToken)).json, []);
  assert.ok((await hqLog()).includes('Support mode · Kai Ocean Adventures · 1 min · ended'));

  // A session with no request for 30 minutes is over.
  await call('POST', `/v1/hq/accounts/${accountId}/support`, staffToken);
  const path = `hqSupportSessions/${s.uid}`;
  const cur = await p.db.get<any>(path);
  await p.db.set(path, { ...cur, startedAt: new Date(Date.now() - 50 * 60_000).toISOString(), lastSeenAt: new Date(Date.now() - 31 * 60_000).toISOString() });
  assert.deepEqual((await call('GET', '/v1/hq/support/sessions', staffToken)).json, []);
  assert.ok((await hqLog()).includes('Support mode · Kai Ocean Adventures · 19 min · idle'));
  assert.equal(await p.db.get(path), null);
});
