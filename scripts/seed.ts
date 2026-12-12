/**
 * Loads local sample data: Makana staff, the Kai Ocean Adventures account (team, tours, add-ons,
 * three websites, partners, promotions, gift cards) with two months of orders and bookings, and a
 * handful of other businesses for Makana HQ.
 *   npm run seed            (refuses if data exists)
 *   npm run seed -- --reset (wipes .data first)
 * Catalog and websites go through the real API. Orders go through the booking service with
 * backdated times, so prices, taxes, fees and capacity follow the same rules as live sales.
 */
import { rmSync, existsSync } from 'node:fs';
import {
  SAMPLE_ADDONS,
  SAMPLE_CATEGORIES,
  SAMPLE_MENUS,
  addDays,
  dayIn,
  instant,
  newId,
  sampleCategories,
  sampleTours,
  sessionsOn,
  type Account,
  type AccountSettings,
  type AuditEntry,
  type Booking,
  type Customer,
  type GiftCard,
  type Member,
  type Notification,
  type Order,
  type Partner,
  type PlanBilling,
  type Site,
  type SupportSession,
  type SupportTicket,
  type Tour
} from '@makana/core';
import { MemoryStore, platformFromEnv, type BillingInvoice } from '@makana/platform';
import { PLACEHOLDERS, placeholderFile } from '@makana/themes';
import { createApi, createAccount, connectedRef, publishSite, userForEmail, P, booking, ThemeStore } from '@makana/api';

const dir = process.env.DATA_DIR ?? '.data';
if (process.argv.includes('--reset')) rmSync(dir, { recursive: true, force: true });
else if (existsSync(`${dir}/db.json`)) {
  console.log(`There's already local data in ${dir}. Run "npm run seed -- --reset" to start over.`);
  process.exit(0);
}

const p = await platformFromEnv();
const api = createApi(p);
const NOW = Date.now();
const TZ = 'Pacific/Honolulu';
const TODAY = dayIn(TZ);
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const t0 = performance.now();

/** Seeded random numbers, so every run makes the same data. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);
const pick = <T>(r: () => number, list: readonly T[]) => list[Math.floor(r() * list.length)]!;

/* ---------- Makana staff ---------- */

const STAFF = [
  ['jordan@makana.example', 'Jordan Reyes'],
  ['alana@makana.example', 'Alana Cruz']
] as const;
for (const [email, name] of STAFF) {
  const u = await userForEmail(p, email, name);
  await p.db.update(P.user(u.id), { staff: true, lastSignInAt: ago(30) });
}
const jordan = await userForEmail(p, STAFF[0][0]);

/* ---------- Makana plan history ---------- */

const PLAN_PRICE: Record<string, number> = { starter: 4900, growth: 14900, pro: 39900 };
await p.db.set(P.coupon('LAUNCH50'), { id: 'LAUNCH50', name: 'Launch offer', percentOff: 50, months: 3, active: true, createdAt: '2026-01-05T19:00:00.000Z' });
await p.billing.coupon({ id: 'LAUNCH50', name: 'Launch offer', percentOff: 50, months: 3 });
/**
 * An account that's been on Makana since `since`: the 30-day trial, then a monthly invoice from the day it ended.
 * Written to Makana's copy and to the local fake Stripe, so plan changes in the dev server carry on from here.
 * `failing`: the card on file is declined and the latest invoice is open after two tries.
 */
async function planHistory(acctId: string, plan: string, since: string, opts: { failing?: boolean; launch50?: boolean } = {}) {
  const b = (await p.db.get<PlanBilling>(P.billing(acctId)))!;
  await p.billing.saveCard({ customer: b.customer, card: { number: opts.failing ? '4000 0000 0000 0341' : '4242 4242 4242 4242', exp: '08/28', cvc: '123' } });
  for (const old of await p.db.list<BillingInvoice>(P.invoices(acctId))) {
    await p.db.delete(P.invoice(acctId, old.id));
    await p.db.delete(`devBilling/${old.id}`);
  }
  const month = (iso: string, n: number) => {
    const d = new Date(iso);
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString();
  };
  const trialEnd = new Date(Date.parse(since) + 30 * 864e5).toISOString();
  const prefix = b.customer.slice(-8).toUpperCase();
  const invoices: BillingInvoice[] = [];
  const add = (start: string, end: string, total: number, reason: string, open = false) => {
    const id = `in_seed_${acctId.slice(0, 6)}${invoices.length}`;
    invoices.push({ id, number: `${prefix}-${String(invoices.length + 1).padStart(4, '0')}`, customer: b.customer, subscription: b.subscription, status: open ? 'open' : 'paid', total, paid: open ? 0 : total, remaining: open ? total : 0, periodStart: start, periodEnd: end, created: start, url: `https://invoice.stripe.com/test/${id}`, pdf: `https://invoice.stripe.com/test/${id}/pdf`, attempts: open ? 2 : 1, nextAttempt: open ? new Date(NOW + 2 * 864e5).toISOString() : null, reason });
  };
  add(since, trialEnd, 0, 'subscription_create');
  let start = trialEnd;
  for (let k = 1; Date.parse(start) <= NOW; k++) {
    const end = month(trialEnd, k);
    const last = Date.parse(end) > NOW;
    add(start, end, opts.launch50 && k <= 3 ? PLAN_PRICE[plan]! / 2 : PLAN_PRICE[plan]!, 'subscription_cycle', last && opts.failing);
    start = end;
  }
  const cur = invoices.at(-1)!;
  const status = opts.failing ? 'past_due' : 'active';
  for (const inv of invoices) {
    await p.db.set(P.invoice(acctId, inv.id), { ...inv, updatedAt: inv.created });
    await p.db.set(`devBilling/${inv.id}`, { ...inv, kind: 'invoice' });
  }
  const sub = (await p.db.get<Record<string, unknown>>(`devBilling/${b.subscription}`))!;
  await p.db.set(`devBilling/${b.subscription}`, { ...sub, status, trialEnd, periodStart: cur.periodStart, periodEnd: cur.periodEnd });
  if (opts.launch50) await p.db.set(`devBilling/${b.subscription}_discount`, { coupon: 'LAUNCH50', kind: 'discount', until: month(trialEnd, 3) });
  await p.db.set(P.billing(acctId), {
    ...b,
    status,
    trialEnd,
    trialUsed: true,
    periodStart: cur.periodStart,
    periodEnd: cur.periodEnd,
    card: { brand: 'visa', last4: opts.failing ? '0341' : '4242', expMonth: 8, expYear: 2028 },
    coupon: opts.launch50 ? { id: 'LAUNCH50', name: 'Launch offer', percentOff: 50, months: 3, waits: false, until: month(trialEnd, 3) } : null,
    failingSince: opts.failing ? cur.created : null,
    updatedAt: cur.created
  } satisfies PlanBilling);
}
const staffToken = (await p.issuer.issue({ uid: jordan.id, email: jordan.email, staff: true })).token;

async function call<T = any>(token: string, method: string, path: string, body?: unknown, raw?: { type: string; data: string }): Promise<T> {
  const res = await api.request(`/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, origin: p.config.dashboardUrl, ...(raw ? { 'content-type': raw.type } : body ? { 'content-type': 'application/json' } : {}) },
    body: raw ? raw.data : body ? JSON.stringify(body) : undefined
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(json)}`);
  return json as T;
}

/* ---------- the account and its team ---------- */

const OWNER = 'leilani@kaiocean.example';
const account = await call(staffToken, 'POST', '/hq/accounts', { name: 'Kai Ocean Adventures', handle: 'kai-ocean', kind: 'both', plan: 'growth', ownerEmail: OWNER, ownerName: 'Leilani Kahale', invite: false });
const a: string = account.id;
await p.db.update(P.account(a), { createdAt: '2026-03-04T19:00:00.000Z' });
await planHistory(a, 'growth', '2026-03-04T19:00:00.000Z');
const ownerUser = await userForEmail(p, OWNER);
await p.db.update(P.user(ownerUser.id), { phone: '(808) 555-0142', lastSignInAt: ago(1) });
const owner = (await p.issuer.issue({ uid: ownerUser.id, email: OWNER, staff: false })).token;
const A = `/accounts/${a}`;
await call(owner, 'PATCH', A, { phone: '(808) 555-0110', contactEmail: 'aloha@kaiocean.example' });

const TEAM: [string, string, Member['role'], number | null][] = [
  ['marcus@kaiocean.example', 'Marcus Bell', 'admin', 120],
  ['tina@kaiocean.example', 'Tina Alvarez', 'sales', 6],
  ['ikaika@kaiocean.example', 'Ikaika Nakamura', 'captain', 60 * 9],
  ['priya@ledgerworks.example', 'Priya Shah', 'accountant', 60 * 26],
  ['dana@kaiocean.example', 'Dana Whitfield', 'designer', 60 * 50],
  ['malia@kaiocean.example', 'Malia Kekona', 'guide', null]
];
for (const [email, name, role, last] of TEAM) {
  const m = await call(owner, 'POST', `${A}/members`, { email, name, role });
  if (last !== null) {
    await p.db.update(P.member(a, m.uid), { status: 'active' });
    await p.db.update(P.user(m.uid), { lastSignInAt: ago(last) });
  }
}
await p.db.update(P.member(a, ownerUser.id), { status: 'active' });

/* ---------- photos, categories, tours, add-ons ---------- */

const photo: Record<string, string> = {};
for (const kind of PLACEHOLDERS) {
  const m = await call(owner, 'POST', `${A}/media?filename=${kind}.svg`, undefined, { type: 'image/svg+xml', data: placeholderFile(kind) });
  await call(owner, 'PATCH', `${A}/media/${m.id}`, { alt: `${kind[0]!.toUpperCase()}${kind.slice(1)} illustration` });
  photo[kind] = m.url;
}
const swap = (src: string) => photo[/\/([a-z]+)\.svg$/.exec(src)?.[1] ?? ''] ?? src;

for (const x of SAMPLE_ADDONS) {
  const { art, ...rest } = x;
  await p.db.set(P.addon(a, x.id), { ...rest, image: photo[art] ?? '', createdAt: ago(60 * 24 * 200), updatedAt: ago(60 * 24 * 30) });
}

const catId: Record<string, string> = {};
for (const c of sampleCategories('sample')) {
  // Made in the mockup's order, so each new one goes last and `position` comes out 0, 1, 2 … (#22).
  const { id, createdAt: _c, updatedAt: _u, tourOrder: _o, position: _p, ...rest } = c;
  const made = await call(owner, 'POST', `${A}/categories`, { ...rest, tourOrder: [], image: rest.image ? { ...rest.image, src: swap(rest.image.src) } : null, gallery: rest.gallery.map((g) => ({ ...g, src: swap(g.src) })) });
  catId[id] = made.id;
}
const tourId: Record<string, string> = {};
for (const t of sampleTours('sample')) {
  const { id, createdAt: _c, updatedAt: _u, ...rest } = t;
  const made = await call(owner, 'POST', `${A}/tours`, { ...rest, categoryIds: t.categoryIds.map((x) => catId[x]).filter(Boolean), images: t.images.map((i) => ({ ...i, src: swap(i.src) })) });
  tourId[id] = made.id;
  // Created a day apart, in the mockup's order, so lists sorted by age match it.
  await p.db.update(P.tour(a, made.id), { createdAt: ago(60 * 24 * (400 - Object.keys(tourId).length)) });
  // The sunrise hike is easy to rebook, so it uses the flexible policy.
  if (id === 'diamond') await p.db.update(P.tour(a, made.id), { policies: { ...made.policies, cancelPolicy: 'flexible' } });
}
for (const c of SAMPLE_CATEGORIES) {
  if (c.tourOrder.length) await call(owner, 'PATCH', `${A}/categories/${catId[c.id]}`, { tourOrder: c.tourOrder.map((x) => tourId[x]).filter(Boolean) });
}
for (const f of [
  { key: 'difficulty', label: 'Difficulty', type: 'select', options: ['Easy', 'Moderate', 'Challenging'], show: true },
  { key: 'vessel', label: 'Vessel or vehicle', type: 'text', options: [], show: true },
  { key: 'min_age', label: 'Minimum age', type: 'number', options: [], show: true },
  { key: 'wheelchair', label: 'Wheelchair accessible', type: 'yesno', options: [], show: true },
  { key: 'internal_code', label: 'Accounting code', type: 'text', options: [], show: false }
])
  await p.db.set(P.field(a, f.key), f);

/* ---------- settings ---------- */

const settings = await booking.settingsOf(p, a);
const s2: AccountSettings = {
  ...settings,
  legalName: 'Kai Ocean Adventures LLC',
  supportEmail: 'aloha@kaiocean.example',
  address: '1125 Ala Moana Blvd, Honolulu, HI 96814',
  brandColor: '#0f3b4c',
  logo: photo.sunset ?? '',
  languages: ['en', 'ja'],
  email: { fromName: 'Kai Ocean Adventures', replyTo: 'aloha@kaiocean.example' },
  fees: [
    { id: 'harbor', name: 'Harbor fee', desc: 'Boat tours from Kewalo Basin', amount: 300, per: 'guest', taxable: true, refundable: true, on: true, scope: 'tours', tourIds: ['sunset', 'turtle', 'whale'].map((x) => tourId[x]!) },
    { id: 'fuel', name: 'Fuel surcharge', desc: 'Charters only', amount: 4, per: 'pct', taxable: true, refundable: true, on: false, scope: 'tours', tourIds: [tourId.charter!] },
    { id: 'booking', name: 'Booking fee', desc: 'Online orders', amount: 0, per: 'order', taxable: false, refundable: false, on: false, scope: 'all', tourIds: [] }
  ],
  slack: { channel: '#ops-bookings' },
  taxes: {
    ...settings.taxes,
    // The Kona manta snorkel runs on Hawaiʻi Island, so it carries that county's rate instead of Oʻahu's.
    rates: [
      ...settings.taxes.rates.slice(0, 1),
      { id: 'get-hawaii', name: 'Hawaii GET (Hawaiʻi Island)', desc: 'For tours that run on Hawaiʻi Island', rate: 0.04712, applies: 'Selected tours', tourIds: [tourId.manta!], on: true },
      ...settings.taxes.rates.slice(1)
    ],
    license: 'GE-012-345-6789-01',
    ein: '99-1234567'
  },
  checkout: { ...settings.checkout, holdMinutes: 10 },
  payments: { ...settings.payments, status: 'enabled', accountId: 'acct_test_kaiocean', connectedAt: '2026-03-05T01:00:00.000Z', bankLast4: '4021' },
  policies: { ...settings.policies, waivers: settings.policies.waivers.map((w) => ({ ...w, signed: w.id === 'ocean' ? 18420 : 2210 })) }
};
await p.db.set(P.settings(a), s2);
await p.db.set(connectedRef('acct_test_kaiocean'), { accountId: a });

// The owner's notification rules, as in the mockup: [dashboard, email, text, Slack].
await p.db.update(P.member(a, ownerUser.id), {
  prefs: {
    events: { booking: [true, true, false, true], big: [true, true, true, true], cancel: [true, true, true, false], full: [true, false, true, false], link: [true, true, false, false], supplier: [true, true, false, false], payout: [true, true, false, false], deploy: [true, true, true, false], domain: [true, true, true, false], reseller: [true, true, false, false] },
    daily: true,
    quietFrom: '21:00',
    quietTo: '05:00'
  }
});

// Developers: two server keys and two webhook endpoints.
for (const [name, scope, used] of [['Server · bookkeeping sync', 'read', 120], ['Server · hotel kiosk', 'write', 60 * 20]] as const) {
  const k = await call(owner, 'POST', `${A}/api-keys`, { name, scope });
  await p.db.update(P.apiKey(a, k.id), { lastUsedAt: ago(used), createdAt: ago(60 * 24 * 120) });
}
// Two weeks of daily [succeeded, sent] counts, as Settings → Developers shows them: the ops endpoint is at 99.9% over
// 7 days; Zapier is at 96.2% with three failed tries today, all for one order.paid event that is waiting to retry.
const hookStats = (seed: number, lo: number, hi: number, fails: Record<number, number>) => {
  const r = rng(seed);
  const out: Record<string, [number, number]> = {};
  for (let d = -13; d <= 0; d++) {
    const n = lo + Math.floor(r() * (hi - lo + 1));
    out[addDays(TODAY, d)] = [n - (fails[d] ?? 0), n];
  }
  return out;
};
const zapierDays = [12, 10, 11, 13, 9, 12, 12];
const hookIds: string[] = [];
for (const [url, events, status, lastAt, stats] of [
  ['https://ops.kaiocean.example/hooks/makana', ['booking.created', 'booking.updated', 'order.refunded'], 200, ago(3), hookStats(41, 100, 130, { [-9]: 2, [-3]: 1 })],
  ['https://hooks.zapier.example/catch/18823', ['order.paid'], 503, ago(8), { ...hookStats(42, 9, 13, { [-11]: 1 }), ...Object.fromEntries(zapierDays.map((n, i) => [addDays(TODAY, i - 6), [n - (i === 6 ? 3 : 0), n]])) }]
] as const) {
  const w = await call(owner, 'POST', `${A}/webhooks`, { url, events });
  await p.db.update(P.webhook(a, w.id), { lastStatus: status, lastAt, stats, createdAt: ago(60 * 24 * 90) });
  hookIds.push(w.id);
}

/* ---------- websites ---------- */

/** Adds a domain's records to the local DNS, as if its owner had added them at the registrar. */
async function addDnsRecords(host: string, only: (r: { type: string; purpose: string }) => boolean = () => true) {
  const site = (await p.db.list<Site>(P.sites(a))).find((s) => s.domains.some((d) => d.host === host))!;
  const d = site.domains.find((x) => x.host === host)!;
  for (const r of d.records ?? []) {
    if (!r.value || !only(r)) continue;
    const key = ({ A: 'a', AAAA: 'aaaa', CNAME: 'cname', TXT: 'txt' } as const)[r.type];
    const cur = await p.dns.lookup(r.name);
    await p.db.set(`devDns/${r.name}`, { ...cur, [key]: [...new Set([...cur[key], r.value])] });
  }
}

/**
 * Connects custom domains through the real API. Live ones get every record and a certificate issued two weeks ago;
 * Kona Night Dives is part way, as in the mockup: only the www CNAME is in place.
 */
async function makeSite(name: string, handle: string, custom: { host: string; www: boolean; live: boolean } | null, publish: boolean, look?: { brand: string; accent: string; scene: string }) {
  const site = await call(owner, 'POST', `${A}/sites`, { name, handle });
  const S = `${A}/sites/${site.id}`;
  if (handle === 'kai-ocean') {
    await call(owner, 'POST', `${S}/pages`, { title: 'FAQ', path: '/faq', preset: 'faq', status: 'published' });
    await call(owner, 'POST', `${S}/pages`, { title: 'Contact us', path: '/contact', preset: 'contact', status: 'published' });
    await call(owner, 'POST', `${S}/pages`, { title: 'Private events', path: '/private-events', preset: 'landing', status: 'draft' });
    // The Overview tab's Analytics card, as in the mockup: GA4 connected, Meta pixel not. A made-up ID that says it's
    // sample data, so pages viewed locally don't report to someone's real property.
    await call(owner, 'PATCH', S, { analytics: { ga4: 'G-SAMPLE0001', metaPixel: '' } });
    // The home page's search settings, as in the mockup's editor page panel (#21). Set before the first publish, so
    // they're in every build and don't add to "Publish N changes".
    const home = (await call<{ id: string; path: string }[]>(owner, 'GET', `${S}/pages`)).find((x) => x.path === '/')!;
    await call(owner, 'PATCH', `${S}/pages/${home.id}`, {
      seo: { title: 'Home | Kai Ocean Adventures', description: 'Small-group sailing, snorkel and whale watch tours from Kewalo Basin Harbor in Honolulu. Free cancellation up to 24 hours before.' }
    });
  }
  await call(owner, 'PUT', `${S}/menus/main-menu`, { handle: 'main-menu', title: 'Main menu', items: SAMPLE_MENUS.main });
  await call(owner, 'PUT', `${S}/menus/footer`, { handle: 'footer', title: 'Footer menu', items: SAMPLE_MENUS.footer });
  if (custom) {
    await call(owner, 'POST', `${S}/domains`, { host: custom.host, www: custom.www });
    const hosts = custom.www ? [custom.host, `www.${custom.host}`] : [custom.host];
    for (const h of hosts) {
      if (custom.live) {
        await addDnsRecords(h);
        await p.certs.attach(h);
        await p.db.set(`devCerts/${h}`, { at: Date.now() - 15 * 864e5 });
      } else if (h.startsWith('www.')) await addDnsRecords(h, (r) => r.purpose === 'point');
    }
    // Two passes: request the certificate, then find it issued.
    for (let i = 0; i < 2; i++) await call(owner, 'POST', `${S}/domains/${custom.host}/check`);
  }
  if (look) await setLook(S, site.mainThemeId, look);
  const deploy = publish ? await call(owner, 'POST', `${S}/publish`) : null;
  return { site: (await p.db.get<Site>(P.site(a, site.id)))!, url: site.url as string, deploy };
}

/**
 * Gives a site its own colours and hero art through the theme editor's API, as an owner would in the design editor,
 * so the Websites cards (#16) look like the mockup's: Harbor's five colour schemes with the brand colour as the
 * dark "Brand" scheme and links, the accent on every button, and the hero's placeholder art.
 */
async function setLook(S: string, themeId: string, look: { brand: string; accent: string; scene: string }) {
  const T = `${S}/themes/${themeId}`;
  const cur = JSON.parse((await call(owner, 'GET', `${T}/file?path=config/settings_data.json`)).content);
  const scheme = (name: string, background: string, text: string, button: string, link: string) => ({ name, settings: { background, text, button, button_text: '#ffffff', link } });
  const color_schemes = {
    light: scheme('Light', '#ffffff', '#16201f', look.accent, look.brand),
    sand: scheme('Sand', '#f6efe4', '#16201f', look.accent, look.brand),
    brand: scheme('Brand', look.brand, '#ffffff', look.accent, '#ffffff'),
    accent: scheme('Accent', look.accent, '#ffffff', look.brand, '#ffffff'),
    dark: scheme('Dark', '#111615', '#f2f3f1', look.accent, '#ffffff')
  };
  await call(owner, 'PUT', `${T}/settings`, { data: { ...cur, current: { ...cur.current, color_schemes } } });
  const index = (await call(owner, 'GET', `${T}/template?name=index`)).json;
  index.sections.hero.settings.placeholder = look.scene;
  await call(owner, 'PUT', `${T}/template?name=index`, { json: index });
}
const main = await makeSite('Kai Ocean Adventures', 'kai-ocean', { host: 'kaioceanhawaii.com', www: true, live: true }, true);
// The main site's deploy history (#20), made by real publishes so the Deploys tab looks like the mockup's: Marcus
// publishes the FAQ page, a Whale Watch Cruise edit publishes itself (auto-publish), and Leilani publishes the Sunset
// Sail tour and the About page. The edits re-save what's there, so only the timestamps move. The older deploys are
// dated back afterwards (the live one keeps its real time, which "Publish N changes" counts from).
const mainLive = await (async () => {
  const S = `${A}/sites/${main.site.id}`;
  const pages = await call<{ id: string; path: string; title: string }[]>(owner, 'GET', `${S}/pages`);
  const page = (path: string) => pages.find((x) => x.path === path)!;
  const marcusUser = await userForEmail(p, 'marcus@kaiocean.example');
  const marcus = (await p.issuer.issue({ uid: marcusUser.id, email: marcusUser.email, staff: false })).token;
  await call(marcus, 'PATCH', `${S}/pages/${page('/faq').id}`, { title: page('/faq').title });
  await call(marcus, 'POST', `${S}/publish`);
  const whale = await call(owner, 'GET', `${A}/tours/${tourId.whale}`);
  await call(owner, 'PATCH', `${A}/tours/${tourId.whale}`, { name: whale.name });
  const acct = (await p.db.get<Account>(P.account(a)))!;
  await publishSite(p, new ThemeStore(p), acct, (await p.db.get<Site>(P.site(a, main.site.id)))!, { auto: 'tour' });
  const sunset = await call(owner, 'GET', `${A}/tours/${tourId.sunset}`);
  await call(owner, 'PATCH', `${A}/tours/${tourId.sunset}`, { name: sunset.name });
  await call(owner, 'PATCH', `${S}/pages/${page('/about').id}`, { title: page('/about').title });
  const live = await call(owner, 'POST', `${S}/publish`);
  for (const [v, min] of [[1, 60 * 24 * 6], [2, 60 * 24 * 3], [3, 60 * 26]] as const) await p.db.update(P.deploy(a, main.site.id, `v${v}`), { createdAt: ago(min) });
  return live as { version: number; files: number };
})();
const whales = await makeSite('Whale Season 2026–27', 'whales', { host: 'whales.kaioceanhawaii.com', www: false, live: true }, true, { brand: '#173f5c', accent: '#f2b632', scene: 'whale' });
const kona = await makeSite('Kona Night Dives', 'kona-night-dives', { host: 'konanightdives.com', www: true, live: false }, false, { brand: '#0b1d3a', accent: '#7fd3ff', scene: 'night' });
// The Kona site only sells the night snorkel; the main site keeps the old sunset URL working.
await call(owner, 'PATCH', `${A}/sites/${kona.site.id}`, { tours: [tourId.manta!] });
await call(owner, 'POST', `${A}/sites/${main.site.id}/redirects`, { from: '/tours/sunset-cruise', to: '/tours/sunset-sail-mai-tai-cruise' });
// Two more edits after the main site's live version, so its page offers "Publish 3 changes" as in the mockup (#18):
// the redirect above, the Private events page made public, and a search description for the FAQ.
{
  const pages = await call<{ id: string; path: string }[]>(owner, 'GET', `${A}/sites/${main.site.id}/pages`);
  const id = (path: string) => pages.find((x) => x.path === path)!.id;
  await call(owner, 'PATCH', `${A}/sites/${main.site.id}/pages/${id('/private-events')}`, { status: 'published' });
  await call(owner, 'PATCH', `${A}/sites/${main.site.id}/pages/${id('/faq')}`, { seo: { description: 'Answers about check-in, weather, what to bring and cancellations for Kai Ocean Adventures tours on Oʻahu.' } });
}
// Visits for reports and the website pages: one stats doc per day, as the sites' beacons write them (visits.ts in the
// API), spread over each site's published pages: the home page most, then tour pages, then the rest.
const pageWeights = async (site: Site) => {
  const built = await p.sites.get(`${site.id}/v${site.liveVersion}/_makana/site.json`);
  const pages: string[] = built ? JSON.parse(built.toString('utf8')).pages : ['/'];
  let tour = 0;
  return pages.map((path) => [path, path === '/' ? 30 : path.startsWith('/tours/') ? 14 / (1 + 0.35 * tour++) : /^\/(activities|categories)\//.test(path) ? 5 : 1.5] as const);
};
for (const [site, base] of [[main.site, 610], [whales.site, 100]] as const) {
  const weights = await pageWeights(site);
  const total = weights.reduce((n, [, w]) => n + w, 0);
  for (let i = 0; i < 400; i++) {
    if (site === whales.site && i > 40) continue;
    const day = addDays(TODAY, -i);
    const r = rng(hash(day + site.id));
    const season = /-(12|01|02|03)-/.test(day) ? 1.25 : 1;
    const visits = Math.round(base * season * (0.8 + r() * 0.4) * (i === 0 ? 0.55 : 1));
    const pages: Record<string, number> = {};
    for (const [path, w] of weights) {
      const n = Math.round(((visits * w) / total) * (0.75 + r() * 0.5));
      if (n) pages[path] = n;
    }
    await p.db.set(P.siteStat(a, site.id, day), { day, visits: Object.values(pages).reduce((n, x) => n + x, 0), pages });
  }
}

/* ---------- partners ---------- */

const partnerId: Record<string, string> = {};
const PARTNERS: [Partner['kind'], string, string, string, number, string, Partner['status'], number, number][] = [
  ['supplier', 'Kona Reef Co.', 'Hawaiʻi Island', 'Tess Hartley', 20, 'Monthly', 'active', 3, 2],
  ['supplier', 'Ohana Luau Partners', 'Oʻahu', 'Manu Fonoti', 15, 'Monthly', 'active', 2, 1],
  ['supplier', 'Maui Sky Zipline', 'Maui', 'Dana Whitfield', 18, 'Monthly', 'requested', 4, 0],
  ['reseller', 'Aloha Concierge', 'Activity desk', 'Ben Akamu', 15, 'Net 15', 'active', 6, 0],
  ['reseller', 'Waikiki Beach Desk', 'Beach kiosk', 'Kalani Ho', 12, 'Weekly', 'active', 4, 0],
  ['reseller', 'Halekai Hotel', 'Hotel (embed)', 'Grace Ito', 10, 'Monthly', 'active', 5, 0],
  ['reseller', 'Island Hopper Travel', 'Online agency', 'Rita Gomes', 20, 'Net 30', 'pending', 3, 0]
];
const ownTours = ['sunset', 'turtle', 'diamond', 'whale', 'circle', 'charter'];
for (const [kind, name, detail, contact, commission, terms, status, tours, selling] of PARTNERS) {
  const id = newId(10);
  partnerId[name] = id;
  const tourIds = kind === 'reseller' ? ownTours.slice(0, tours).map((x) => tourId[x]!) : [];
  const slug = name.toLowerCase().replace(/[^a-z]+/g, '');
  await p.db.set(P.partner(a, id), { id, kind, name, detail, contact, email: `${contact.split(' ')[0]!.toLowerCase()}@${slug}.example`, commission, terms, status, tours, tourIds, selling, accountId: '', createdAt: kind === 'supplier' && status === 'active' ? '2026-02-12T20:00:00.000Z' : ago(60 * 24 * 180), updatedAt: ago(60 * 24 * 20) } satisfies Partner);
}

// The Embeds tab's allowed sites, as in the mockup (#19): the hotel and the activity desk sell from their own sites,
// credited to them. Made-up .example domains, so nothing real can load the components.
for (const [domain, partner] of [['halekaihotel.example', 'Halekai Hotel'], ['alohaconcierge.example', 'Aloha Concierge']] as const) {
  await call(owner, 'POST', `${A}/sites/${main.site.id}/embeds/allowed`, { domain, partnerId: partnerId[partner] });
}

/* ---------- customers ---------- */

type CustSpec = { key: string; name: string; email: string; phone: string; tags: string[]; source: string };
const REAL: CustSpec[] = [
  { key: 'c1', name: 'Maya Thompson', email: 'maya.t@example.com', phone: '(808) 555-0142', tags: ['Repeat', 'Kamaʻāina'], source: 'kaioceanhawaii.com' },
  { key: 'c2', name: 'Daniel Okafor', email: 'd.okafor@example.com', phone: '(415) 555-0188', tags: [], source: 'Phone (POS)' },
  { key: 'c3', name: 'Sofia Reyes', email: 'sofia.reyes@example.com', phone: '(213) 555-0119', tags: ['Repeat'], source: 'whales.kaioceanhawaii.com' },
  { key: 'c4', name: 'Kenji Watanabe', email: 'kenji.w@example.jp', phone: '+81 3-5550-0123', tags: ['VIP', 'Charter'], source: 'Phone (POS)' },
  { key: 'c5', name: 'Emily Carter', email: 'emily.carter@example.com', phone: '(206) 555-0173', tags: [], source: 'Aloha Concierge (reseller)' },
  { key: 'c6', name: 'Lucas Martin', email: 'lucas.m@example.ca', phone: '(604) 555-0160', tags: ['Repeat'], source: 'kaioceanhawaii.com' },
  { key: 'c7', name: 'Aisha Rahman', email: 'aisha.r@example.com', phone: '(312) 555-0105', tags: ['Gift card'], source: 'kaioceanhawaii.com' },
  { key: 'c8', name: 'Noah Fischer', email: 'noah.fischer@example.de', phone: '+49 30 5550 1847', tags: [], source: 'Halekai Hotel (embed)' },
  { key: 'c9', name: 'Hana Kim', email: 'hana.kim@example.com', phone: '(808) 555-0131', tags: ['Kamaʻāina', 'Repeat', 'VIP'], source: 'Phone (POS)' },
  { key: 'c10', name: 'Olivia Brooks', email: 'obrooks@example.com', phone: '(503) 555-0194', tags: ['Refunded'], source: 'kaioceanhawaii.com' },
  { key: 'c11', name: 'Mateo Silva', email: 'mateo.silva@example.com', phone: '(646) 555-0177', tags: [], source: 'Waikiki Beach Desk (reseller)' },
  { key: 'c12', name: 'Grace Lee', email: 'grace.lee@example.com', phone: '(808) 555-0156', tags: [], source: 'kaioceanhawaii.com' }
];
const cust: Record<string, Customer> = {};
for (const c of REAL) cust[c.key] = await booking.findOrCreateCustomer(p, a, { name: c.name, email: c.email, phone: c.phone, source: c.source, tags: c.tags, marketing: true }, ago(60 * 24 * 70));

const FIRST = ['Maya', 'Daniel', 'Sofia', 'Kenji', 'Emily', 'Lucas', 'Aisha', 'Noah', 'Hana', 'Olivia', 'Mateo', 'Grace', 'Ethan', 'Chloe', 'Ravi', 'Isla', 'Marcus', 'Zoe', 'Tomás', 'Leah', 'Kai', 'Nora', 'Owen', 'Priya', 'Jonah', 'Ava', 'Felix', 'Mei', 'Liam', 'Sara'];
const LAST = ['Thompson', 'Okafor', 'Reyes', 'Watanabe', 'Carter', 'Martin', 'Rahman', 'Fischer', 'Kim', 'Brooks', 'Silva', 'Lee', 'Novak', 'Dubois', 'Patel', 'Kealoha', 'Bennett', 'Moreau', 'García', 'Cohen', 'Lindqvist', 'Akana', 'Murphy', 'Shah', 'Fujita', 'Lopez'];
const AREA = ['808', '808', '808', '415', '206', '310', '503', '702', '312', '604', '646', '512'];
const ascii = (s: string) => s.normalize('NFD').replace(/[^\w]/g, '').toLowerCase();
const TAKEN = new Set(REAL.map((c) => c.name));
let personN = 0;
const pool: Customer[] = [];
async function someone(r: () => number, source: string, at: string): Promise<Customer> {
  if (pool.length > 40 && r() < 0.12) return pick(r, pool);
  let f = pick(r, FIRST);
  let l = pick(r, LAST);
  while (TAKEN.has(`${f} ${l}`)) [f, l] = [pick(r, FIRST), pick(r, LAST)];
  personN++;
  const c = await booking.findOrCreateCustomer(p, a, { name: `${f} ${l}`, email: `${ascii(f)}.${ascii(l)}${personN}@example.com`, phone: `(${pick(r, AREA)}) 555-${String(1000 + Math.floor(r() * 8999)).slice(0, 4)}`, source, marketing: r() < 0.6, tags: r() < 0.14 ? ['Kamaʻāina'] : [] }, at);
  pool.push(c);
  return c;
}

/* ---------- orders: the plan ---------- */

const tours = new Map<string, Tour>();
for (const [k, id] of Object.entries(tourId)) tours.set(k, (await p.db.get<Tour>(P.tour(a, id)))!);
type Step = { at: number; run: () => Promise<void>; key?: string };
const plan: Step[] = [];
const orderOf: Record<string, string> = {};

const BASE: Record<string, number> = { sunset: 0.9, luau: 0.12, manta: 0.25, charter: 1 };
/** Where orders come from, weighted like the mockup's channel report: about half the main site, a fifth by phone, the rest partners. */
const CH: [Order['channel'], string, number][] = [
  ['website', 'main', 53],
  ['website', 'whales', 4],
  ['phone', 'Tina Alvarez', 10],
  ['phone', 'Marcus Bell', 9],
  ['reseller', 'Aloha Concierge', 9],
  ['reseller', 'Waikiki Beach Desk', 6],
  ['embed', 'Halekai Hotel', 9]
];
const CH_TOTAL = CH.reduce((n, c) => n + c[2], 0);
const pickCh = (x: number): [Order['channel'], string] => {
  let at = x * CH_TOTAL;
  for (const [ch, src, w] of CH) if ((at -= w) < 0) return [ch, src];
  return ['website', 'main'];
};
const UTM = ['google / organic', 'direct', 'google / cpc', 'facebook / social', 'instagram / social', 'tripadvisor / referral', 'email / newsletter'];
const DEVICES = ['iPhone', 'iPhone', 'Android', 'Mac', 'Windows', 'iPad'];
const NOTES = ['', '', '', '', '', '', 'Vegetarian', 'Weak swimmer', 'Celebrating anniversary', 'Shellfish allergy', 'Celebrating a birthday'];

/** Seats the mockup's real orders take, so history leaves room for them. */
const REAL_SEATS: Record<string, number> = {};

type RealLine = { t: string; d: number; tm: string; a: number; k: number; kam?: boolean; add?: Record<string, number> };
type RealOrder = { key: string; c: string; ago: number; ch: Order['channel']; src: string; pay: 'paid' | 'link' | 'deposit' | 'invoice' | 'cash'; method: string; lines: RealLine[]; utm?: string; landing?: string; after?: 'refund' | 'partial' | 'cancel'; reason?: string };
const REAL_ORDERS: RealOrder[] = [
  { key: '4604', c: 'c1', ago: 4, ch: 'website', src: 'main', pay: 'paid', method: 'Apple Pay', lines: [{ t: 'sunset', d: 0, tm: '17:15', a: 2, k: 1, add: { maitai: 2 } }], utm: 'google / cpc', landing: '/tours/sunset-sail-mai-tai-cruise' },
  { key: '4603', c: 'c2', ago: 9, ch: 'phone', src: 'Tina Alvarez', pay: 'link', method: 'Payment link', lines: [{ t: 'turtle', d: 1, tm: '11:00', a: 2, k: 2 }, { t: 'diamond', d: 2, tm: '05:30', a: 2, k: 0 }] },
  { key: '4602', c: 'c3', ago: 52, ch: 'website', src: 'whales', pay: 'paid', method: 'Visa ··4242', lines: [{ t: 'whale', d: 0, tm: '13:00', a: 2, k: 0 }], utm: 'instagram / social', landing: '/' },
  { key: '4601', c: 'c4', ago: 96, ch: 'phone', src: 'Tina Alvarez', pay: 'deposit', method: 'Card (MOTO)', lines: [{ t: 'charter', d: 3, tm: '14:30', a: 1, k: 0, add: { catering: 1, photographer: 1 } }] },
  { key: '4600', c: 'c5', ago: 140, ch: 'reseller', src: 'Aloha Concierge', pay: 'invoice', method: 'Reseller invoice', lines: [{ t: 'turtle', d: 0, tm: '08:00', a: 4, k: 0 }] },
  { key: '4599', c: 'c6', ago: 220, ch: 'website', src: 'main', pay: 'paid', method: 'Mastercard ··5454', lines: [{ t: 'circle', d: 1, tm: '07:30', a: 2, k: 1 }], utm: 'tripadvisor / referral', landing: '/tours/north-shore-circle-island-tour' },
  { key: '4598', c: 'c7', ago: 300, ch: 'website', src: 'main', pay: 'paid', method: 'Gift card + card', lines: [{ t: 'luau', d: 2, tm: '17:00', a: 2, k: 0 }], utm: 'direct', landing: '/activities/luau-and-culture' },
  { key: '4597', c: 'c8', ago: 410, ch: 'embed', src: 'Halekai Hotel', pay: 'paid', method: 'Google Pay', lines: [{ t: 'turtle', d: 0, tm: '14:00', a: 2, k: 0 }] },
  { key: '4596', c: 'c9', ago: 600, ch: 'phone', src: 'Marcus Bell', pay: 'cash', method: 'Cash', lines: [{ t: 'diamond', d: 0, tm: '05:30', a: 3, k: 0, kam: true }] },
  { key: '4595', c: 'c10', ago: 1300, ch: 'website', src: 'main', pay: 'paid', method: 'Visa ··1881', lines: [{ t: 'sunset', d: -1, tm: '17:15', a: 2, k: 0 }], utm: 'google / organic', landing: '/', after: 'refund', reason: 'Weather cancellation' },
  { key: '4594', c: 'c11', ago: 1500, ch: 'reseller', src: 'Waikiki Beach Desk', pay: 'invoice', method: 'Reseller invoice', lines: [{ t: 'manta', d: 4, tm: '18:30', a: 2, k: 0 }] },
  { key: '4593', c: 'c12', ago: 2100, ch: 'website', src: 'main', pay: 'paid', method: 'Visa ··0005', lines: [{ t: 'turtle', d: -1, tm: '11:00', a: 1, k: 1 }], utm: 'google / cpc', landing: '/tours/turtle-canyon-snorkel', after: 'partial', reason: 'Child did not attend' },
  { key: '4592', c: 'c1', ago: 2900, ch: 'website', src: 'whales', pay: 'paid', method: 'Visa ··4242', lines: [{ t: 'whale', d: 5, tm: '09:00', a: 2, k: 1 }], utm: 'email / newsletter', landing: '/' },
  { key: '4591', c: 'c9', ago: 4300, ch: 'phone', src: 'Tina Alvarez', pay: 'paid', method: 'Card (MOTO)', lines: [{ t: 'sunset', d: 6, tm: '17:15', a: 4, k: 2, kam: true }] },
  { key: '4590', c: 'c6', ago: 5200, ch: 'website', src: 'main', pay: 'paid', method: 'Visa ··3220', lines: [{ t: 'circle', d: 2, tm: '07:30', a: 2, k: 0 }], utm: 'direct', landing: '/', after: 'cancel', reason: 'Customer request, more than 24 h ahead' }
];
for (const o of REAL_ORDERS) for (const l of o.lines) if (!o.after) REAL_SEATS[`${l.t}|${addDays(TODAY, l.d)}|${l.tm}`] = (REAL_SEATS[`${l.t}|${addDays(TODAY, l.d)}|${l.tm}`] ?? 0) + (l.t === 'charter' ? 1 : l.a + l.k);

const siteOf = (src: string) => (src === 'whales' ? whales.site : main.site);
const startedAt = (date: string, time: string) => instant(date, time, TZ) <= NOW;

function realStep(o: RealOrder) {
  plan.push({
    at: NOW - o.ago * 60_000,
    key: o.key,
    run: async () => {
      const at = ago(o.ago);
      const placed = await booking.placeOrder(p, a, {
        customer: cust[o.c]!,
        channel: o.ch,
        siteId: o.ch === 'website' ? siteOf(o.src).id : undefined,
        partnerId: o.ch === 'reseller' || o.ch === 'embed' ? partnerId[o.src] : undefined,
        rep: o.ch === 'phone' ? o.src : undefined,
        landing: o.landing,
        utm: o.utm,
        device: o.ch === 'website' ? 'iPhone' : '',
        lines: o.lines.map((l) => {
          const date = addDays(TODAY, l.d);
          const tickets: Record<string, number> = l.t === 'charter' ? { unit: 1 } : l.kam ? { kamaaina: l.a, child: l.k } : { adult: l.a, child: l.k };
          return { tourId: tourId[l.t]!, date, time: l.tm, tickets, addons: l.add, checkedIn: !o.after && startedAt(date, l.tm) && o.pay !== 'link' };
        }),
        pay: o.pay,
        method: o.method,
        paymentId: /card|visa|master|apple|google|gift/i.test(o.method) ? `pi_test_${newId(14)}` : '',
        by: { name: o.ch === 'phone' ? o.src : o.ch === 'website' ? '' : o.src },
        createdAt: at,
        force: true,
        quiet: true
      });
      orderOf[o.key] = placed.order.id;
      const id = placed.order.id;
      const ord = placed.order;
      if (o.pay === 'link' && ord.payLink) {
        await p.db.update(P.order(a, id), { payLink: { ...ord.payLink, openedAt: ago(o.ago - 4), device: 'iPhone' }, timeline: [...ord.timeline, { ic: 'eye', text: 'Payment link opened on iPhone', at: ago(o.ago - 4), by: '' }] });
      }
      if (o.after) {
        const cancelAt = o.after === 'refund' ? ago(o.ago - 60 * 18) : o.after === 'partial' ? ago(60 * 20) : ago(o.ago - 600);
        // A partial refund gives back the child ticket and its harbor fee, with tax.
        const amount = o.after === 'partial' ? Math.round((ord.lines[0]!.tickets.find((t) => t.id === 'child')!.price + 300) * (1 + ord.taxRate)) : ord.paid;
        await p.db.update(P.order(a, id), {
          status: o.after === 'partial' ? 'partial' : o.after === 'refund' ? 'refunded' : 'cancelled',
          refunded: amount,
          reason: o.reason,
          timeline: [...ord.timeline, ...(o.after === 'partial' ? [] : [{ ic: 'xc', text: `Booking cancelled · ${o.reason}`, at: cancelAt, by: o.after === 'refund' ? 'Marcus Bell' : '' }]), { ic: 'refresh', text: `Refunded ${(amount / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })} to the card · ${o.reason}`, at: cancelAt, by: 'Marcus Bell' }],
          updatedAt: cancelAt
        });
        if (o.after !== 'partial') for (const b of placed.bookings) await p.db.update(P.booking(a, b.id), { status: 'cancelled', checkedIn: false, updatedAt: cancelAt });
        else {
          const b = placed.bookings[0]!;
          await p.db.update(P.booking(a, b.id), { status: 'checked-in', checkedIn: true, guests: b.guests.map((g) => ({ ...g, checkedIn: g.type !== 'child' })), note: 'Child stayed at the hotel; refunded the child ticket.' });
        }
      }
    }
  });
}
REAL_ORDERS.forEach(realStep);

// History: every departure from 62 days back to 14 days ahead, filled like the real business.
const repeatsWanted: [string, number][] = [
  ['c1', 2],
  ['c3', 1],
  ['c6', 1],
  ['c9', 4],
  ['c11', 1]
];
const r0 = rng(2026);
for (let off = -62; off <= 14; off++) {
  const date = addDays(TODAY, off);
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  for (const [k, t] of tours) {
    if (t.status !== 'active') continue;
    for (const s of sessionsOn(t, date, [])) {
      const r = rng(hash(`${k}${date}${s.time}`));
      if (k === 'charter' && r() > 0.35) continue;
      const realSeats = REAL_SEATS[`${k}|${date}|${s.time}`] ?? 0;
      if (k === 'charter' && realSeats) continue;
      const ahead = Math.max(0, off);
      const fill = Math.min(1, (BASE[k] ?? 0.72) * (dow === 0 || dow === 6 ? 1.08 : 1) * Math.max(0.35, 1 - ahead * 0.035) * (0.82 + r() * 0.3));
      let left = (k === 'charter' ? 1 : Math.round(s.cap * fill)) - realSeats;
      const depAt = instant(date, s.time, TZ);
      while (left > 0) {
        const family = !['luau', 'manta', 'sunset'].includes(k) || r() < 0.25;
        let adults = k === 'charter' ? 1 : 1 + Math.floor(r() * r() * 4) + (r() < 0.6 ? 1 : 0);
        let kids = k === 'charter' || !family ? 0 : Math.floor(r() * r() * 3);
        const infants = family && r() < 0.05 ? 1 : 0;
        if (adults + kids > left) {
          adults = Math.min(adults, left);
          kids = Math.max(0, Math.min(kids, left - adults));
        }
        left -= k === 'charter' ? 1 : adults + kids;
        const hi = Math.min(depAt - 30 * 60_000, NOW - 6 * 60_000);
        const lo = Math.max(depAt - 35 * 864e5, NOW - 75 * 864e5);
        if (hi <= lo) continue;
        const at = lo + (hi - lo) * (1 - r() * r());
        const [ch, src] = pickCh(r());
        // The whale-season site sells only the whale tour, and most of that tour's web sales.
        const chan: [Order['channel'], string] = ch === 'website' && k === 'whale' ? ['website', r() < 0.8 ? 'whales' : 'main'] : ch === 'website' ? ['website', 'main'] : [ch, src];
        const kam = adults > 0 && r() < 0.12 && chan[0] !== 'reseller';
        const tickets: Record<string, number> = k === 'charter' ? { unit: 1 } : { [kam ? 'kamaaina' : 'adult']: adults, child: kids, infant: infants };
        const addons: Record<string, number> = {};
        if (k === 'sunset' && r() < 0.3) addons.maitai = adults;
        if (['turtle', 'whale', 'sunset'].includes(k) && r() < 0.18) addons.photo = 1;
        if (k === 'turtle' && r() < 0.1) addons.gopro = 1;
        if (['diamond', 'circle'].includes(k) && r() < 0.35) addons.pickup = adults + kids;
        if (k === 'charter' && r() < 0.5) addons.catering = 1;
        const checked = depAt < NOW && (date < TODAY ? r() > 0.05 : r() > 0.25);
        const cancelled = r() < 0.025;
        const rr = r();
        plan.push({
          at,
          run: async () => {
            const iso = new Date(at).toISOString();
            let customer: Customer;
            const want = date < addDays(TODAY, -7) ? repeatsWanted.find((x) => x[1] > 0 && r0() < 0.02) : undefined;
            if (want) {
              want[1]--;
              customer = cust[want[0]]!;
            } else customer = await someone(r, chan[0] === 'website' ? primary(siteOf(chan[1])) : chan[0] === 'phone' ? 'Phone (POS)' : `${chan[1]} (${chan[0]})`, iso);
            const pay = chan[0] === 'reseller' ? 'invoice' : chan[0] === 'phone' && rr < 0.12 ? 'cash' : 'paid';
            const method = pay === 'invoice' ? 'Reseller invoice' : pay === 'cash' ? 'Cash' : chan[0] === 'phone' ? 'Card (MOTO)' : pick(r, ['Visa ··4242', 'Apple Pay', 'Google Pay', 'Mastercard ··5454', 'Amex ··0005', 'Visa ··1881']);
            const placed = await booking.placeOrder(p, a, {
              customer,
              channel: chan[0],
              siteId: chan[0] === 'website' ? siteOf(chan[1]).id : undefined,
              partnerId: chan[0] === 'reseller' || chan[0] === 'embed' ? partnerId[chan[1]] : undefined,
              rep: chan[0] === 'phone' ? chan[1] : undefined,
              landing: chan[0] === 'website' ? (r() < 0.5 ? `/tours/${t.slug}` : '/') : '',
              utm: chan[0] === 'website' ? pick(r, UTM) : '',
              device: chan[0] === 'website' || chan[0] === 'embed' ? pick(r, DEVICES) : '',
              lines: [{ tourId: t.id, date, time: s.time, tickets, addons, checkedIn: checked && !cancelled, guestNote: pick(r, NOTES) }],
              pay,
              method,
              paymentId: pay === 'paid' ? `pi_test_${newId(14)}` : '',
              by: { name: chan[0] === 'phone' ? chan[1] : chan[0] === 'website' ? '' : chan[1] },
              createdAt: iso,
              force: true,
              quiet: true
            });
            if (cancelled) {
              const o = placed.order;
              const when = new Date(Math.min(NOW - 60_000, at + (depAt - at) * 0.5)).toISOString();
              await p.db.update(P.order(a, o.id), { status: pay === 'invoice' ? 'cancelled' : 'refunded', refunded: o.paid, reason: 'Customer request, more than 24 h ahead', timeline: [...o.timeline, { ic: 'xc', text: 'Booking cancelled · customer request', at: when, by: 'Tina Alvarez' }, { ic: 'refresh', text: 'Refunded in full under the Standard policy', at: when, by: 'Tina Alvarez' }], updatedAt: when });
              for (const b of placed.bookings) await p.db.update(P.booking(a, b.id), { status: 'cancelled', checkedIn: false, updatedAt: when });
            }
          }
        });
      }
    }
  }
}
function primary(s: Site) {
  return (s.domains.find((d) => d.primary && d.status === 'active') ?? s.domains[0])!.host;
}

plan.sort((x, y) => x.at - y.at);
// Order numbers count up from #1001.
await p.db.set(P.counter(a, 'orders'), { next: 1001 });
console.log(`Placing ${plan.length} orders…`);
for (const s of plan) await s.run();

for (const c of await p.db.list<Customer>(P.customers(a))) await booking.refreshCustomer(p, a, c.id);
// Tags like the mockup's customer list (#23): Repeat for 2+ orders, VIP for $1,500+ spent. The 12 mockup customers
// keep the tags they were given above.
{
  const mockup = new Set(Object.values(cust).map((c) => c.id));
  for (const c of await p.db.list<Customer>(P.customers(a))) {
    if (mockup.has(c.id)) continue;
    const tags = [...c.tags, ...(c.orders > 1 ? ['Repeat'] : []), ...(c.ltv >= 150_000 ? ['VIP'] : [])];
    if (tags.length > c.tags.length) await p.db.update(P.customer(a, c.id), { tags });
  }
}

// The Zapier endpoint's latest order.paid: tried 14, 13 and 8 minutes ago (HTTP 503 each time), next try in 22 minutes.
{
  const paid = (await p.db.list<Order>(P.orders(a))).filter((o) => o.status === 'paid' && o.createdAt <= ago(14)).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0]!;
  const payload = JSON.stringify({ id: `evt_${newId(16)}`, type: 'order.paid', created: ago(14), account: a, data: { order: paid, amount: paid.paid } });
  const id = newId(14);
  await p.db.set(P.delivery(a, id), { id, webhookId: hookIds[1]!, type: 'order.paid', payload, attempts: 3, nextAt: NOW + 22 * 60_000, lastStatus: 503, createdAt: ago(14) });
}
console.log(`  orders done in ${((performance.now() - t0) / 1000).toFixed(1)} s`);

/* ---------- past commission payouts to resellers ---------- */

// Each reseller has been paid through its last settlement, so "owed" covers only the current period.
{
  const dowToday = new Date(`${TODAY}T12:00:00Z`).getUTCDay();
  const paidThrough: Record<string, string> = {
    Weekly: addDays(TODAY, -((dowToday + 6) % 7) - 1),
    'Net 15': addDays(TODAY, -16),
    Monthly: addDays(`${TODAY.slice(0, 7)}-01`, -1),
    'Net 30': addDays(TODAY, -31)
  };
  const partners = await p.db.list<Partner>(P.partners(a));
  for (const o of await p.db.list<Order>(P.orders(a))) {
    const x = partners.find((y) => y.id === o.partnerId);
    const through = x && paidThrough[x.terms];
    if (!through || dayIn(TZ, Date.parse(o.createdAt)) > through || o.tags.includes('Commission paid')) continue;
    await p.db.update(P.order(a, o.id), { tags: [...o.tags, 'Commission paid'] });
  }
}

/* ---------- texts sent this month ---------- */

// The 2-hour reminder goes by text to every guest with a phone number; payment links go by text too.
{
  const month = TODAY.slice(0, 7);
  const bookings = await p.db.list<Booking>(P.bookings(a));
  const reminders = bookings.filter((b) => b.phone && b.date.startsWith(month) && b.date <= TODAY && b.status !== 'cancelled').length;
  const links = (await p.db.list<Order>(P.orders(a))).filter((o) => o.payLink && o.customer.phone && o.payLink.sentAt.slice(0, 7) === month).length;
  await p.db.set(P.usage(a, month), { texts: reminders + links });
}

/* ---------- scheduled messages already sent ---------- */

// Reminders and thank-yous whose time has passed went out on schedule, so the job runner starts from now.
{
  const tours = new Map((await p.db.list<Tour>(P.tours(a))).map((t) => [t.id, t]));
  for (const b of await p.db.list<Booking>(P.bookings(a), { where: [['date', '>=', addDays(TODAY, -3)], ['date', '<=', addDays(TODAY, 1)]] })) {
    const dep = instant(b.date, b.time, TZ);
    const end = dep + (tours.get(b.tourId)?.durationMinutes ?? 120) * 6e4;
    const sent = [NOW >= dep - 24 * 36e5 && '24h', NOW >= dep - 2 * 36e5 && '2h', NOW >= end + 3 * 36e5 && 'thanks'].filter((x): x is string => !!x);
    if (sent.length) await p.db.update(P.booking(a, b.id), { sent });
  }
}

/* ---------- guest details: names, waivers and checkout answers ---------- */

const HOTELS = ['Hilton Hawaiian Village', 'Waikiki Beach Marriott', 'Hyatt Regency Waikiki', 'Royal Hawaiian', 'Halekai Hotel', 'Airbnb in Kaimukī', 'Outrigger Reef', 'Moana Surfrider', 'Staying with family in Kailua', 'Ilikai Hotel'];
const tourDocs = new Map((await p.db.list<Tour>(P.tours(a))).map((t) => [t.id, t]));
function answerFor(q: Tour['questions'][number], r: () => number, adult: boolean, lead: Booking): string {
  const l = q.label.toLowerCase();
  if (!q.req && r() < 0.55 && !/diet|21/.test(l)) return '';
  switch (q.type) {
    case 'yesno':
      return /21|older|adult/.test(l) ? (adult ? 'Yes' : 'No') : r() < 0.8 ? 'Yes' : 'No';
    case 'checks':
      return r() < 0.7 ? 'None' : pick(r, q.options);
    case 'select':
    case 'radio':
      return pick(r, q.options);
    case 'weight': {
      const lo = Number(q.min) || 40;
      const hi = Number(q.max) || 275;
      return String(adult ? Math.round(120 + r() * Math.min(100, hi - 120)) : Math.round(lo + r() * 50));
    }
    case 'height':
      return adult ? `${5 + (r() < 0.3 ? 1 : 0)} ft ${Math.floor(r() * 12)} in` : `4 ft ${6 + Math.floor(r() * 6)} in`;
    case 'number':
      return String(Math.round((Number(q.min) || 1) + r() * 5));
    case 'consent':
      return 'Agreed';
    case 'email':
      return lead.email;
    case 'phone':
      return lead.phone;
    default:
      if (/hotel|staying|rental/.test(l)) return pick(r, HOTELS);
      if (/emergency/.test(l)) return `${pick(r, FIRST)} ${lead.name.split(' ').pop()} · (808) 555-${String(100 + Math.floor(r() * 899)).padStart(4, '0')}`;
      if (/celebrat/.test(l)) return r() < 0.3 ? pick(r, ['Anniversary', 'Birthday', 'Honeymoon', 'Graduation']) : '';
      return '';
  }
}
for (const b of await p.db.list<Booking>(P.bookings(a))) {
  const t = tourDocs.get(b.tourId);
  if (!t || !b.guests.length) continue;
  const r = rng(hash(b.id));
  const last = b.name.split(' ').pop()!;
  const done = b.date < TODAY || b.checkedIn;
  const guests = b.guests.map((g, i) => {
    const adult = !/child|infant/i.test(g.type);
    const name = i === 0 ? b.name : `${pick(r, FIRST)} ${r() < 0.6 ? last : pick(r, LAST)}`;
    const answers: Record<string, string> = {};
    for (const q of t.questions.filter((x) => x.per === 'guest' && (x.tickets === 'all' || !x.tickets || x.tickets === g.type))) {
      const v = answerFor(q, r, adult, b);
      if (v) answers[q.id] = v;
    }
    return { ...g, name, waiver: done || b.status === 'cancelled' ? true : r() < (i === 0 ? 0.85 : 0.65), answers };
  });
  const answers: Record<string, string> = { ...b.answers };
  for (const q of t.questions.filter((x) => x.per === 'booking')) {
    if (answers[q.id]) continue;
    const v = answerFor(q, r, true, b);
    if (v) answers[q.id] = v;
  }
  await p.db.set(P.booking(a, b.id), { ...b, guests, answers });
}

/* ---------- promotions and gift cards ---------- */

const day = (d: number) => addDays(TODAY, d);
const yr = Number(TODAY.slice(0, 4));
const promos = [
  { code: 'MAHALO10', kind: 'pct', value: 10, limit: null, uses: 214, from: '', to: '', applies: 'all', tourIds: [], note: 'Thank-you code for past guests' },
  { code: 'WHALES26', kind: 'order', value: 1500, limit: 500, uses: 61, from: `${yr}-12-15`, to: `${yr + 1}-04-15`, applies: 'tours', tourIds: [tourId.whale], note: 'Whale season launch' },
  { code: 'KAMAAINA', kind: 'pct', value: 15, limit: null, uses: 388, from: '', to: '', applies: 'own', tourIds: [], note: 'Hawaii residents · ID at check-in' },
  { code: 'BLACKFRI', kind: 'pct', value: 25, limit: 500, uses: 492, from: `${yr}-11-27`, to: `${yr}-12-01`, applies: 'all', tourIds: [], note: 'Black Friday sale' }
];
for (const x of promos) {
  const id = newId(10);
  await p.db.set(P.promo(a, id), { id, perCustomer: null, minSpend: 0, channels: { web: true, pos: true }, paused: false, createdAt: ago(60 * 24 * 90), updatedAt: ago(60 * 24 * 10), ...x });
}
const autos = [
  { name: 'Book 30+ days ahead', kind: 'pct', value: 10, cond: 'lead', n: 30, applies: 'own', combine: false, on: true, used: 612 },
  { name: 'Groups of 8 or more', kind: 'pct', value: 12, cond: 'group', n: 8, applies: 'all', combine: true, on: true, used: 88 },
  { name: 'Last-minute seats', kind: 'pct', value: 15, cond: 'fill', n: 50, applies: 'own', combine: false, on: false, used: 0 },
  { name: 'Second tour in the same order', kind: 'amount', value: 2000, cond: 'multi', n: 2, applies: 'all', combine: true, on: true, used: 143 }
];
for (const x of autos) {
  const id = newId(10);
  await p.db.set(P.auto(a, id), { id, tourIds: [], createdAt: ago(60 * 24 * 120), updatedAt: ago(60 * 24 * 12), ...x });
}
const gcDate = (s: string) => `${s}T20:00:00.000Z`;
const lastNov = (d: number) => `${yr}-11-${String(d).padStart(2, '0')}`;
const cards: Omit<GiftCard, 'id' | 'createdAt' | 'updatedAt'>[] = [
  { code: '7KQ2-M4XD', balance: 15000, original: 20000, buyer: 'Aisha Rahman', recipient: 'Lena Rahman', email: 'lena.r@example.com', message: 'Happy birthday! Go see the turtles.', expiresAt: `${yr + 5}-11-18`, disabled: false, history: [{ text: 'Purchased on kaioceanhawaii.com', amount: 20000, at: gcDate(lastNov(18)) }, { text: `Used on order #${orderOf['4598']}`, amount: -5000, at: ago(300) }] },
  { code: 'P9ZD-2RWA', balance: 25000, original: 25000, buyer: 'Lucas Martin', recipient: 'Jen Martin', email: 'jen.m@example.ca', message: '', expiresAt: `${yr + 5}-12-02`, disabled: false, history: [{ text: 'Purchased on kaioceanhawaii.com', amount: 25000, at: gcDate(`${yr}-12-02`) }] },
  { code: '4HWX-Q8LT', balance: 0, original: 10000, buyer: 'Grace Lee', recipient: 'Grace Lee', email: 'grace.lee@example.com', message: '', expiresAt: `${yr + 5}-10-07`, disabled: false, history: [{ text: 'Issued by Leilani Kahale · service recovery', amount: 10000, at: gcDate(`${yr}-10-07`) }, { text: 'Used on an earlier order', amount: -10000, at: gcDate(`${yr}-10-30`) }] },
  { code: 'ZT3M-9CVE', balance: 7500, original: 7500, buyer: 'Kai Ocean Adventures', recipient: 'Halekai Hotel concierge', email: 'concierge@halekaihotel.example', message: 'Mahalo for sending guests our way!', expiresAt: `${yr + 1}-11-30`, disabled: false, history: [{ text: 'Issued by Marcus Bell · partner thank-you', amount: 7500, at: gcDate(lastNov(30)) }] }
];
for (const g of cards) {
  const id = newId(10);
  await p.db.set(P.giftcard(a, id), { id, ...g, createdAt: g.history[0]!.at, updatedAt: g.history.at(-1)!.at });
  // Order 4598 was paid partly with this card.
  if (g.code === '7KQ2-M4XD') await p.db.update(P.order(a, orderOf['4598']!), { giftcards: [{ id, code: g.code, amount: 5000, returned: 0 }] });
}

/* ---------- notifications and the audit log ---------- */

const tourHref = (k: string) => `/tours/${tourId[k]}`;
const o4604 = (await p.db.get<Order>(P.order(a, orderOf['4604']!)))!;
const o4603 = (await p.db.get<Order>(P.order(a, orderOf['4603']!)))!;
const o4595 = (await p.db.get<Order>(P.order(a, orderOf['4595']!)))!;
const usd = (c: number) => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const sunsetToday = (await booking.departures(p, a, TODAY, TODAY, { tourId: tourId.sunset })).find((d) => d.time === '17:15');
const NOTIFS: (Omit<Notification, 'id' | 'readBy' | 'at' | 'events'> & { events?: string[]; m: number; read: boolean })[] = [
  { ic: 'ticket', tone: 'ok', kind: 'Bookings', title: 'New booking · Sunset Sail, today 5:15 PM', body: `Maya Thompson booked 2 adults + 1 child via kaioceanhawaii.com · ${usd(o4604.totals.total)}`, href: `/orders/${o4604.id}`, events: ['booking'], m: 4, read: false },
  { ic: 'alert', tone: 'warn', kind: 'Bookings', title: `Sunset Sail is ${sunsetToday ? Math.round((sunsetToday.booked / sunsetToday.cap) * 100) : 96}% full today`, body: `Only ${sunsetToday ? Math.max(0, sunsetToday.cap - sunsetToday.booked) : 2} seats left on the 5:15 PM departure. Consider opening a waitlist.`, href: tourHref('sunset'), events: ['full'], m: 9, read: false },
  { ic: 'link', tone: 'info', kind: 'Payments', title: 'Payment link opened by Daniel Okafor', body: `Order #${o4603.id} · ${usd(o4603.totals.total)} · seats held for 15 minutes`, href: `/orders/${o4603.id}`, m: 5, read: false },
  { ic: 'shield', tone: 'warn', kind: 'Websites', title: 'konanightdives.com is waiting on DNS', body: 'We can’t see the A record yet. Most registrars update within an hour.', href: '/websites', events: ['domain'], m: 45, read: false },
  { ic: 'dollar', tone: 'ok', kind: 'Payments', title: 'Payout of $18,442.16 is on the way', body: 'Expected in your bank account ending 4021 tomorrow.', href: '/settings/payments', events: ['payout'], m: 180, read: true },
  { ic: 'refresh', tone: 'info', kind: 'Bookings', title: 'Kona Reef Co. updated availability', body: 'Manta Ray Night Snorkel: Tuesdays are now closed through January.', href: tourHref('manta'), events: ['supplier'], m: 260, read: true },
  { ic: 'rocket', tone: 'ok', kind: 'Websites', title: `kaioceanhawaii.com published (v${mainLive.version})`, body: 'Deployed by Leilani Kahale', href: `/websites/${main.site.id}`, m: 300, read: true },
  { ic: 'xc', tone: 'danger', kind: 'Payments', title: `Refund issued · #${o4595.id}`, body: `Weather cancellation, full refund of ${usd(o4595.refunded)} to Olivia Brooks.`, href: `/orders/${o4595.id}`, events: ['cancel'], m: 1300, read: true },
  { ic: 'userplus', tone: 'info', kind: 'System', title: 'Priya Shah accepted your invite', body: 'Role: Accountant', href: '/settings/team', m: 1500, read: true },
  { ic: 'mail', tone: 'mute', kind: 'System', title: 'Reminder emails sent', body: '86 guests received their 24-hour reminder for tomorrow’s departures.', href: '/settings/emails', m: 1560, read: true },
  { ic: 'star', tone: 'ok', kind: 'Bookings', title: 'Aloha Concierge sold 14 tickets this week', body: 'Commission owed at 15%.', href: '/partners', m: 2900, read: true }
];
for (const n of NOTIFS) {
  const { m, read, events = [], ...rest } = n;
  const id = `${(NOW - m * 60_000).toString(36)}${newId(4)}`;
  await p.db.set(P.notification(a, id), { id, ...rest, events, readBy: read ? [ownerUser.id] : [], at: ago(m) } satisfies Notification);
}
const AUDIT: [string, string, string, number][] = [
  ['Leilani Kahale', 'Changed price · Sunset Sail adult $119 → $129', '72.253.14.8', 60],
  ['Tina Alvarez', `Sent payment link · #${o4603.id}`, '72.253.14.20', 9],
  ['Marcus Bell', 'Closed session · Turtle Canyon Dec 25, all times', '72.253.14.11', 240],
  ['Jordan Reyes (Makana support)', 'Viewed account in support mode · 12 min', '34.82.10.4', 1440],
  ['Leilani Kahale', 'Invited malia@kaiocean.example as Guide', '72.253.14.8', 2000],
  ['System', 'Rotated webhook signing secret', '', 4300]
];
for (const [who, what, ip, m] of AUDIT) {
  const id = `${(NOW - m * 60_000).toString(36)}${newId(6)}`;
  await p.db.set(P.audit(a, id), { id, who, uid: '', what, ip, at: ago(m) } satisfies AuditEntry);
}

/* ---------- reseller allotments (set after the order history, which predates them) ---------- */

for (const k of ownTours) {
  const t = (await p.db.get<Tour>(P.tour(a, tourId[k]!)))!;
  await p.db.update(P.tour(a, t.id), { resale: { ...t.resale, allotments: { [partnerId['Aloha Concierge']!]: 10, [partnerId['Waikiki Beach Desk']!]: 6 }, blocked: [partnerId['Island Hopper Travel']!] } });
}

/* ---------- Makana HQ: other businesses, requests, tickets ---------- */

const OTHERS: [string, string, 'operator' | 'reseller' | 'both', string, string, string, AccountSettings['payments']['status'], string, string | null][] = [
  ['Aloha Concierge', 'aloha-concierge', 'reseller', 'growth', 'Ben Akamu', 'ben@alohaconcierge.example', 'enabled', '2026-04-08', 'aloha-concierge'],
  ['Kona Reef Co.', 'kona-reef', 'operator', 'pro', 'Tess Hartley', 'tess@konareef.example', 'enabled', '2026-02-12', 'kona-reef'],
  ['Ohana Luau Partners', 'ohana-luau', 'operator', 'pro', 'Manu Fonoti', 'manu@ohanaluau.example', 'enabled', '2026-01-20', 'ohana-luau'],
  ['Maui Sky Zipline', 'maui-sky-zip', 'operator', 'growth', 'Dana Whitfield', 'dana@mauiskyzip.example', 'restricted', '2026-06-03', 'maui-sky-zip'],
  ['Halekai Hotel Activities', 'halekai', 'reseller', 'starter', 'Grace Ito', 'grace@halekaihotel.example', 'enabled', '2026-08-15', null]
];
const otherIds: Record<string, string> = {};
for (const [name, handle, kind, plan, ownerName, email, stripe, since, siteHandle] of OTHERS) {
  const { account: acct } = await createAccount(p, null, { name, handle, kind, plan, ownerEmail: email, ownerName, invite: false }, 'seed');
  otherIds[name] = acct.id;
  await p.db.update(P.account(acct.id), { createdAt: `${since}T19:00:00.000Z` });
  await planHistory(acct.id, plan, `${since}T19:00:00.000Z`, { failing: handle === 'maui-sky-zip', launch50: handle === 'kona-reef' });
  const st = await booking.settingsOf(p, acct.id);
  const stripeId = `acct_test_${handle.replace(/-/g, '')}`;
  await p.db.set(P.settings(acct.id), { ...st, payments: { ...st.payments, status: stripe, accountId: stripeId, bankLast4: '1234', ...(stripe === 'restricted' ? { due: ['individual.verification.document'], disabledReason: 'requirements.past_due' } : {}) } });
  await p.db.set(connectedRef(stripeId), { accountId: acct.id });
  // Suppliers that are on Makana: Kai Ocean's resold tours pay them their net through Stripe.
  if (partnerId[name]) await p.db.update(P.partner(a, partnerId[name]!), { accountId: acct.id });
  for (const m of await p.db.list<Member>(P.members(acct.id))) await p.db.update(P.member(acct.id, m.uid), { status: 'active' });
  // HQ's account drawer shows the owner's last sign-in: a few hours to a few days ago.
  const signedIn = { 'aloha-concierge': 3, 'kona-reef': 26, 'ohana-luau': 6, 'maui-sky-zip': 70, halekai: 200 }[handle] ?? 12;
  await p.db.update(P.user((await userForEmail(p, email)).id), { lastSignInAt: new Date(Date.now() - signedIn * 36e5).toISOString() });
  if (siteHandle) {
    const ownerTok = (await p.issuer.issue({ uid: (await userForEmail(p, email)).id, email, staff: false })).token;
    const site = await call(ownerTok, 'POST', `/accounts/${acct.id}/sites`, { name, handle: siteHandle });
    // A live website is part of what makes HQ count a business as Active rather than Onboarding.
    await call(ownerTok, 'POST', `/accounts/${acct.id}/sites/${site.id}/publish`);
    // HQ's Domains & services page: one certificate stuck provisioning, one that Google couldn't issue. These
    // .example names can't be connected through the API, so they're added here and then checked for real.
    if (handle === 'maui-sky-zip' || handle === 'ohana-luau') {
      const host = handle === 'maui-sky-zip' ? 'mauiskyzip.example' : 'ohanaluau.example';
      const token = `seed${handle.replace(/-/g, '')}`;
      const cur = (await p.db.get<Site>(P.site(acct.id, site.id)))!;
      await p.db.update(P.site(acct.id, site.id), { domains: [...cur.domains, { host, primary: false, status: 'issuing-certificate', managed: false, token, addedAt: `${since}T20:00:00.000Z`, records: [] }] });
      const auth = (await p.certs.authorize(host))!;
      await p.db.set(`devDns/${host}`, { a: [p.config.lbIpv4], aaaa: [p.config.lbIpv6], cname: [], txt: [] });
      await p.db.set(`devDns/_makana.${host}`, { a: [], aaaa: [], cname: [], txt: [`makana-verify=${token}`] });
      await p.db.set(`devDns/${auth.name}`, { a: [], aaaa: [], cname: [auth.value], txt: [] });
      if (handle === 'maui-sky-zip') await p.db.set(`devCerts/${host}`, { at: Date.now(), failed: 'A CAA record on mauiskyzip.example doesn’t allow Google to issue certificates (add pki.goog)' });
      else await p.db.set(`devCerts/${host}`, { at: Date.now() + 365 * 864e5 });
      await call(ownerTok, 'POST', `/accounts/${acct.id}/sites/${site.id}/domains/${host}/check`);
    }
  }
}

const REQUESTS = [
  { business: 'Hanalei Bay Paddle Co.', name: 'Kanoa Medeiros', email: 'kanoa@hanaleipaddle.example', phone: '(808) 555-0108', type: 'operator', location: 'Kauaʻi, HI', website: 'hanaleipaddle.example', volume: '400–1,000 bookings / month', current: 'Spreadsheets and phone', sells: 'Kayak tours, SUP rentals', note: '', m: 35, status: 'new', checks: { website: true, email: true, phone: true, business: false } },
  { business: 'Big Island Lava Treks', name: 'Renee Castillo', email: 'renee@lavatreks.example', phone: '(808) 555-0167', type: 'operator', location: 'Hilo, HI', website: 'lavatreks.example', volume: '1,000+ bookings / month', current: 'Another booking platform', sells: 'Guided hikes, helicopter add-ons', note: 'Called Renee. Moving 3 guides over from their current platform in January.', m: 190, status: 'review', checks: { website: true, email: true, phone: true, business: true } },
  { business: 'Waikiki Activity Hub', name: 'Sam Pereira', email: 'sam@waikikihub.example', phone: '(808) 555-0122', type: 'reseller', location: 'Honolulu, HI', website: 'waikikihub.example', volume: '1,000+ bookings / month', current: 'Custom website plugin', sells: 'Resells 60+ local tours', note: '', m: 600, status: 'new', checks: { website: true, email: false, phone: true, business: true } },
  { business: 'Maui Sunrise Cycles', name: 'Ellie Tran', email: 'ellie@example.com', phone: '(808) 555-0181', type: 'both', location: 'Kula, HI', website: '', volume: 'Under 100 bookings / month', current: 'Nothing yet', sells: 'Haleakalā bike descents', note: 'No website yet. Asked what they sell today and where.', m: 1500, status: 'info', checks: { website: false, email: false, phone: true, business: false } },
  { business: 'Kauai Sea Caves Charters', name: 'Leo Fontaine', email: 'leo@seacaves.example', phone: '(808) 555-0144', type: 'operator', location: 'Port Allen, HI', website: 'seacaves.example', volume: '100–400 bookings / month', current: 'Another booking platform', sells: 'Nā Pali boat tours', note: '', m: 4100, status: 'approved', checks: { website: true, email: true, phone: true, business: true } },
  { business: 'Paradise Party Bus', name: 'Troy Akana', email: 'troy@gmail.example', phone: '555-01', type: 'operator', location: 'Honolulu, HI', website: '', volume: 'Under 100 bookings / month', current: 'Spreadsheets and phone', sells: 'Party bus rentals', note: 'Declined: vehicle rentals, not tours or activities.', m: 2900, status: 'declined', checks: { website: false, email: false, phone: false, business: false } }
] as const;
for (const r of REQUESTS) {
  const { m, ...rest } = r;
  const id = newId(10);
  let accountId = '';
  if (r.status === 'approved') {
    const { account: acct } = await createAccount(p, null, { name: r.business, handle: 'sea-caves', kind: 'operator', plan: 'starter', ownerEmail: r.email, ownerName: r.name, invite: false }, 'seed');
    accountId = acct.id;
    await p.db.update(P.account(acct.id), { createdAt: ago(m - 30) });
    await p.db.set(P.settings(acct.id), { ...(await booking.settingsOf(p, acct.id)), payments: { ...(await booking.settingsOf(p, acct.id)).payments, status: 'pending' } });
  }
  await p.db.set(P.request(id), { id, ...rest, checks: { ...rest.checks }, accountId, createdAt: ago(m), updatedAt: ago(Math.max(0, m - 20)) });
}

const TICKETS: [number, string, string, SupportTicket['priority'], SupportTicket['status'], string, number, string][] = [
  [2291, 'Stripe says “restricted”, payouts paused', 'Maui Sky Zipline', 'high', 'open', 'Jordan Reyes', 120, 'Stripe says our account is restricted and payouts are paused. Can you help? We have guests booked this weekend.'],
  [2290, 'Custom domain stuck on provisioning', 'Ohana Luau Partners', 'normal', 'waiting', 'Jordan Reyes', 300, 'Our domain has said “provisioning” since yesterday.'],
  [2287, 'How do I add a kamaʻāina price?', 'Kona Reef Co.', 'low', 'solved', 'Alana Cruz', 1440, 'How do I add a kamaʻāina price for residents?'],
  [2284, 'Reseller commissions export to QuickBooks', 'Aloha Concierge', 'normal', 'open', '', 2880, 'Is there a way to export reseller commissions in a format QuickBooks can import?']
];
for (const [n, subject, acctName, priority, status, assignee, m, text] of TICKETS) {
  const id = `S-${n}`;
  const [, , , , ownerName, email] = OTHERS.find((o) => o[0] === acctName)!;
  const replies = assignee ? [{ by: assignee, text: 'Thanks for reaching out! Looking now. I’ve opened your account in support mode.', at: ago(m - 15), internal: false, staff: true }] : [];
  const note = n === 2291 ? [{ by: 'Jordan Reyes', text: 'Checked Stripe: verification document expired. Sent a new onboarding link.', at: ago(m - 30), internal: true, staff: true }] : [];
  await p.db.set(P.ticket(id), { id, number: n, subject, accountId: otherIds[acctName] ?? '', accountName: acctName, priority, status, assignee, email, messages: [{ by: `${ownerName} (owner)`, text, at: ago(m), internal: false, staff: false }, ...replies, ...note], createdAt: ago(m), updatedAt: ago(Math.max(1, m - 15)) } satisfies SupportTicket);
}
// HQ's Support page: Alana is in Kona Reef Co.'s dashboard. Sessions end after 30 idle minutes, so this one shows
// for half an hour after seeding (then it's ended and logged like any other).
const alana = await userForEmail(p, 'alana@makana.example');
await p.db.set(P.supportSession(alana.id), { uid: alana.id, who: 'Alana Cruz', accountId: otherIds['Kona Reef Co.']!, accountName: 'Kona Reef Co.', startedAt: ago(8), lastSeenAt: ago(0) } satisfies SupportSession);
await p.db.set(P.hqCounter('tickets'), { next: 2292 });
// The mockup's staff actions from before today. Certificate lines come from connecting the sample domains above.
const HQ_AUDIT: [string, string, number][] = [
  ['Jordan Reyes', 'Approved Kauai Sea Caves Charters · plan Starter', 4100],
  ['Jordan Reyes', 'Support mode · Kai Ocean Adventures · 12 min · ended', 1440],
  ['Alana Cruz', 'Support mode · Kona Reef Co. · started', 8],
  ['Jordan Reyes', 'Changed plan · Ohana Luau Partners growth → pro', 9000],
  ['Alana Cruz', 'Declined request · duplicate of Aloha Concierge', 12000]
];
for (const [who, what, m] of HQ_AUDIT) {
  const id = `${(NOW - m * 60_000).toString(36)}${newId(6)}`;
  await p.db.set(P.hqAudit(id), { id, who, uid: '', what, ip: '', at: ago(m) });
}

// Guests in the middle of checking out on the website (#23): real seat holds on two of today's later departures, so
// Overview and Bookings show "18/24 · 2 held" like the mockup. Like any hold they run out after the account's hold
// time (15 minutes), so they show for a while after seeding and then the seats go back on sale. Made last, so the
// clock starts when the seed finishes.
{
  const at = Date.now();
  const holdMs = (await booking.settingsOf(p, a)).checkout.holdMinutes * 60_000;
  const later = (await booking.departures(p, a, TODAY)).filter((d) => !d.tour.unit && !d.closed && instant(d.date, d.time, TZ) > at + 60 * 60_000 && d.cap - d.booked >= 3);
  for (const [i, d] of [later[0], later[later.length - 1]].filter((d, j, all) => d && all.indexOf(d) === j).entries()) {
    const id = newId(20);
    const started = at - (2 + i * 3) * 60_000;
    await p.db.set(P.hold(a, id), { id, tourId: d!.tourId, session: d!.key, date: d!.date, time: d!.time, seats: 2 - i, until: new Date(started + holdMs).toISOString(), createdAt: new Date(started).toISOString() });
  }
}

if (p.db instanceof MemoryStore) await p.db.flush();
const orders = await p.db.list<Order>(P.orders(a));
const bookings = await p.db.list<Booking>(P.bookings(a));
console.log(`
Seeded Kai Ocean Adventures in ${((performance.now() - t0) / 1000).toFixed(1)} s:
  ${orders.length} orders (#${Math.min(...orders.map((o) => o.number))}–#${Math.max(...orders.map((o) => o.number))}), ${bookings.length} bookings, ${pool.length + REAL.length} customers
  Main site version ${mainLive.version}, ${mainLive.files} files

  Dashboard   ${p.config.dashboardUrl}
  Live site   ${main.url}

Sign in as ${OWNER} (owner), tina@kaiocean.example (sales), ikaika@kaiocean.example (captain)
or jordan@makana.example (Makana staff). Locally the sign-in code is shown on the sign-in screen.
`);
