import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountSettings, PagePatch, TourPatch, TourInput, can, embedDomain, formatMoney, hostCovered, slugify, durationLabel, time12, taxLabel, timeAgo, dayOfIso } from '../src/index.ts';

test('patch bodies never fill in defaults for fields that were not sent', () => {
  assert.deepEqual(PagePatch.parse({ path: '/events' }), { path: '/events' });
  assert.deepEqual(PagePatch.parse({ seo: { title: 'X' } }), { seo: { title: 'X' } });
  assert.deepEqual(TourPatch.parse({ slug: 'turtle-snorkel' }), { slug: 'turtle-snorkel' });
  assert.throws(() => TourPatch.parse({ slug: 'Not A Slug' }));
  // Create bodies still get defaults.
  assert.equal(TourInput.shape.status.parse(undefined), 'draft');
});

test('formatting helpers', () => {
  assert.equal(slugify('Sunset Sail & Mai Tai!'), 'sunset-sail-mai-tai');
  assert.equal(slugify('Hāʻena Coast'), 'haena-coast');
  assert.equal(formatMoney(12900), '$129');
  assert.equal(formatMoney(12950), '$129.50');
  assert.equal(time12('14:30'), '2:30 PM');
  assert.equal(durationLabel(150), '2.5 hr');
  assert.equal(durationLabel(45), '45 min');
});

test('roles', () => {
  assert.equal(can('designer', 'websites', 'full'), true);
  assert.equal(can('designer', 'catalog', 'full'), false);
  assert.equal(can('guide', 'websites', 'view'), false);
  assert.equal(can('owner', 'account', 'full'), true);
});

test('private tours charge for guests over the included group, up to the maximum', async () => {
  const { priceLine } = await import('../src/calc.ts');
  const tour = TourInput.parse({ name: 'Charter', slug: 'charter', priceUnit: 'group', priceFrom: 145000, groupSize: 6, groupMax: 12, extraGuest: 9500 });
  const base = { tourId: 'x', date: '2026-12-10', time: '10:00' };
  const plain = priceLine({ ...tour, id: 'x', status: 'active' } as never, { ...base, tickets: { unit: 1 }, addons: {} }, [], { today: '2026-12-01' });
  assert.equal(plain.guests, 6);
  assert.equal(plain.seats, 1);
  assert.equal(plain.sub, 145000);
  const more = priceLine({ ...tour, id: 'x', status: 'active' } as never, { ...base, tickets: { unit: 1, extra: 9 }, addons: {} }, [], { today: '2026-12-01' });
  assert.equal(more.guests, 12, 'capped at groupMax');
  assert.equal(more.seats, 1, 'extra guests do not take another boat');
  assert.equal(more.sub, 145000 + 6 * 9500);
});

test('discounts: the bigger one wins, combinable ones stack, and never more than the tickets cost', async () => {
  const { discountsFor } = await import('../src/calc.ts');
  const line = { tourId: 't', source: 'own' as const, date: '2026-12-20', guests: 2, sub: 10000, add: 0, adjust: 0, fill: null };
  const promo = { id: 'p', code: 'TEN', kind: 'pct' as const, value: 10, limit: null, perCustomer: null, uses: 0, from: '' as const, to: '' as const, applies: 'all' as const, tourIds: [], minSpend: 0, channels: { web: true, pos: true }, paused: false };
  const auto = { id: 'a', name: 'Ahead', kind: 'pct' as const, value: 20, cond: 'lead' as const, n: 5, applies: 'all' as const, tourIds: [], combine: false, on: true };
  const o = { today: '2026-12-10', firstOrder: null };
  assert.deepEqual(discountsFor([line], { ...o, promo, autos: [auto] }).discounts.map((d) => d.amount), [2000], 'the automatic discount saves more');
  assert.deepEqual(discountsFor([line], { ...o, promo, autos: [{ ...auto, combine: true }] }).discounts.map((d) => d.amount), [2000, 1000]);
  assert.deepEqual(discountsFor([line], { ...o, promo, autos: [{ ...auto, value: 5 }] }).discounts.map((d) => d.kind), ['promo']);
  const huge = discountsFor([line], { ...o, promo: { ...promo, kind: 'order', value: 9000 }, autos: [{ ...auto, combine: true, kind: 'amount', value: 5000 }] });
  assert.equal(huge.amount, 10000, 'capped at the tickets');
  assert.deepEqual(huge.discounts.map((d) => d.amount), [5000, 5000]);
});

test('allowed sites for the booking components: cleaned domains, subdomains covered (#19)', () => {
  assert.equal(embedDomain('https://www.Hotel-Site.com/book?x=1'), 'www.hotel-site.com');
  assert.equal(embedDomain('halekaihotel.example:8080'), 'halekaihotel.example');
  assert.equal(embedDomain('localhost'), 'localhost');
  for (const bad of ['', 'hotel', '10.0.0.1', 'bad_name.com', 'a..com', 'hotel.c0m', 'not a domain']) assert.equal(embedDomain(bad), null, bad);
  assert.ok(hostCovered('www.hotel.com', 'hotel.com'));
  assert.ok(hostCovered('Hotel.com', 'hotel.com'));
  assert.ok(!hostCovered('myhotel.com', 'hotel.com'));
  assert.ok(!hostCovered('hotel.com', 'www.hotel.com'));
  // Accounts saved before #19 have no list: the components run only on their Makana sites.
  assert.deepEqual(AccountSettings.parse({}).embeds, { allowed: [] });
});

test('relative times, tax labels and last-booking days read the same everywhere (#23)', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  const before = (min: number) => new Date(now - min * 60_000).toISOString();
  assert.equal(timeAgo(before(0.5), now), 'just now');
  assert.equal(timeAgo(before(14), now), '14 min ago');
  assert.equal(timeAgo(before(251), now), '4 hr ago', 'not "251 min ago"');
  assert.equal(timeAgo(before(60 * 24 * 3), now), '3 d ago');
  assert.equal(timeAgo('', now), '');
  assert.equal(taxLabel({ taxRate: 0.04712, taxes: [{ name: 'Hawaii GET', rate: 0.04712 }], lines: [{}] }), 'Hawaii GET 4.712%');
  assert.equal(taxLabel({ taxRate: 0.045, taxes: [{ name: 'State', rate: 0.04 }, { name: 'County', rate: 0.005 }] }), 'State 4% + County 0.5%');
  assert.equal(taxLabel({ taxRate: 0.04712, taxes: [{ name: 'Hawaii GET', rate: 0.04712 }], lines: [{}, { taxRate: 0.1 }] }), 'Tax', 'lines at different rates');
  assert.equal(taxLabel({ taxRate: 0.04712 }), 'Tax 4.712%', 'orders from before names were kept');
  assert.equal(dayOfIso('2026-12-12T03:00:00Z', 'Pacific/Honolulu'), '2026-12-11');
  assert.equal(dayOfIso('2026-12-12', 'Pacific/Honolulu'), '2026-12-12', 'a bare day stays that day');
});
