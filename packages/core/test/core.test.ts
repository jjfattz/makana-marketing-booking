import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PagePatch, TourPatch, TourInput, can, formatMoney, slugify, durationLabel, time12 } from '../src/index.ts';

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
