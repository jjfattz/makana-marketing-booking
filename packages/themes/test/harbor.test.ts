import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sampleTours, sampleCategories, SAMPLE_MENUS, type Page } from '@makana/core';
import { loadLibraryTheme, checkTheme, ThemeRenderer, buildSite, analyticsTags, blankTheme, presetTemplate, unzipTheme, zipTheme, sectionFromSchema, themePreview, PREVIEW_DEFAULTS, type SiteData } from '../src/index.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const page = (id: string, title: string, path: string, template: string, system = false): Page => ({ id, title, path, template, status: 'published', system, seo: { title: '', description: '', noindex: false }, createdAt: NOW, updatedAt: NOW });
const data: SiteData = {
  site: { id: 'main', name: 'Kai Ocean Adventures', handle: 'kai-ocean', url: 'https://kaioceanhawaii.com', locale: 'en-US', currency: 'USD', tourPrefix: 'tours', categoryPrefix: 'activities' },
  tours: sampleTours('/media').filter((t) => t.status === 'active'),
  categories: sampleCategories('/media'),
  pages: [page('home', 'Home', '/', 'index', true), page('tours', 'All tours', '/tours', 'tours', true), page('cart', 'Cart', '/cart', 'cart', true), page('about', 'About us', '/about', 'page')],
  menus: [{ handle: 'main-menu', title: 'Main menu', items: SAMPLE_MENUS.main }, { handle: 'footer', title: 'Footer', items: SAMPLE_MENUS.footer }]
};

test('Harbor passes theme check with no errors', async () => {
  const { text, binary } = await loadLibraryTheme('harbor');
  const issues = checkTheme(text, [...text.keys(), ...binary.keys()]);
  const errors = issues.filter((i) => i.severity === 'error');
  assert.deepEqual(errors, []);
});

test('Harbor renders every template without issues', async () => {
  const { text } = await loadLibraryTheme('harbor');
  const r = new ThemeRenderer(text, data, { assetUrl: (p) => `/${p}` });
  const sunset = data.tours[0];
  const cases = [
    { template: 'index', path: '/', page: data.pages[0] },
    { template: 'tours', path: '/tours', page: data.pages[1] },
    { template: 'tour', path: '/tours/' + sunset.slug, tour: sunset },
    { template: 'category', path: '/activities/snorkel-tours', category: data.categories[1] },
    { template: 'page', path: '/about', page: data.pages[3] },
    { template: 'cart', path: '/cart', page: data.pages[2] },
    { template: '404', path: '/404' }
  ];
  for (const c of cases) {
    const out = await r.renderPage(c);
    assert.deepEqual(out.issues, [], `${c.template}: ${JSON.stringify(out.issues)}`);
    assert.match(out.html, /<!doctype html>/);
    assert.match(out.html, /Kai Ocean Adventures/);
    assert.doesNotMatch(out.html, /Translation missing|Liquid error|\[object Object\]/, c.template);
  }
  const tour = await r.renderPage(cases[2]);
  assert.match(tour.html, /<h1 class="tour-hero__title">Sunset Sail &amp; Mai Tai Cruise<\/h1>/);
  assert.match(tour.html, /\$129/);
  assert.match(tour.html, /5:15 PM/);
  assert.match(tour.html, /"@type":"TouristTrip"/);
  assert.match(tour.html, /Is parking available\?/);
  assert.match(tour.html, /<makana-calendar tour="sunset" label="Check availability">/);
  const withScript = await new ThemeRenderer(text, data, { assetUrl: (p) => `/${p}`, componentsUrl: 'https://api.test/v1/embed.js?account=a&site=s' }).renderPage(cases[2]);
  assert.match(withScript.html, /<script src="https:\/\/api.test\/v1\/embed.js\?account=a&amp;site=s" async><\/script>/);
  const home = await r.renderPage(cases[0]);
  assert.match(home.html, /href="\/activities\/snorkel-tours"/);
  assert.match(home.html, /class="color-brand|color-brand/);
  assert.match(home.html, /--bg: #0f3b4c/);
  const cat = await r.renderPage(cases[3]);
  assert.match(cat.html, /Turtle Canyon Snorkel/);
  // The category's gallery (#22) is a strip of photos with their alt text.
  assert.match(cat.html, /class="gallery gallery--carousel"/);
  assert.match(cat.html, /alt="Manta ray under the lights at night"/);
  assert.match(cat.html, /Manta Ray Night Snorkel/);
});

test('design mode marks sections and blocks', async () => {
  const { text } = await loadLibraryTheme('harbor');
  const r = new ThemeRenderer(text, data, { assetUrl: (p) => `/${p}`, designMode: true });
  const out = await r.renderPage({ template: 'index', path: '/', page: data.pages[0] });
  assert.match(out.html, /data-section-id="hero"/);
  assert.match(out.html, /data-block-id="b1"/);
  assert.match(out.html, /data-section-group="header-group"/);
  assert.match(out.html, /makana-preview/);
  assert.match(out.html, /<meta name="robots" content="noindex">/);
});

test('editor state overrides files, and broken sections don’t blank the page', async () => {
  const { text } = await loadLibraryTheme('harbor');
  const r = new ThemeRenderer(text, data, { assetUrl: (p) => `/${p}`, designMode: true });
  const tpl = { sections: { a: { type: 'rich-text', settings: { heading: 'Edited {{ site.name }}' } }, b: { type: 'nope' } }, order: ['a', 'b'] };
  const out = await r.renderPage({ template: 'index', path: '/', templateJson: tpl });
  assert.match(out.html, /Edited Kai Ocean Adventures/);
  assert.equal(out.issues.length, 1);
  assert.match(out.issues[0].message, /doesn't exist/);
});

test('custom liquid strips scripts', async () => {
  const { text } = await loadLibraryTheme('harbor');
  const r = new ThemeRenderer(text, data, { assetUrl: (p) => `/${p}` });
  const tpl = { sections: { c: { type: 'custom-liquid', settings: { liquid: '<p onclick="x()">Hi {{ site.name }}</p><script>alert(1)</script><a href="javascript:alert(1)">x</a>' } } }, order: ['c'] };
  const out = await r.renderPage({ template: 'index', path: '/', templateJson: tpl });
  assert.match(out.html, /<p>Hi Kai Ocean Adventures<\/p>/);
  assert.doesNotMatch(out.html, /alert\(1\)/);
});

test('builds the whole site', async () => {
  const { text, binary } = await loadLibraryTheme('harbor');
  const res = await buildSite({ files: text, paths: [...text.keys(), ...binary.keys()], data, redirects: [{ id: 'r', from: '/old', to: '/tours', createdAt: NOW }], readAsset: async (p) => binary.get(p) ?? null, version: 7 });
  assert.deepEqual(res.issues, []);
  const paths = res.files.map((f) => f.path);
  for (const p of ['index.html', 'tours/index.html', 'about/index.html', 'cart/index.html', '404.html', 'tours/sunset-sail-mai-tai-cruise/index.html', 'activities/snorkel-tours/index.html', 'assets/theme.css', 'sitemap.xml', 'robots.txt', '_makana/redirects.json']) {
    assert.ok(paths.includes(p), `missing ${p}`);
  }
  assert.ok(!paths.includes('tours/mokulua-islands-kayak-tour/index.html'), 'draft tours are not published');
  const home = res.files.find((f) => f.path === 'index.html')!.body as string;
  assert.match(home, /\/assets\/theme.css\?v=7/);
  const sitemap = res.files.find((f) => f.path === 'sitemap.xml')!.body as string;
  assert.match(sitemap, /https:\/\/kaioceanhawaii.com\/tours\/turtle-canyon-snorkel/);
});

test('analytics tags go in the head of every published page, never in renders for the editor', async () => {
  const { text, binary } = await loadLibraryTheme('harbor');
  const build = (analytics?: { ga4?: string; metaPixel?: string }) =>
    buildSite({ files: text, paths: [...text.keys(), ...binary.keys()], data, redirects: [], readAsset: async (p) => binary.get(p) ?? null, version: 1, analytics });
  const res = await build({ ga4: 'G-8K2XQ7R1PD', metaPixel: '1234567890123456' });
  const pages = res.files.filter((f) => f.path.endsWith('.html'));
  assert.ok(pages.some((f) => f.path === '404.html'));
  for (const f of pages) {
    const html = f.body as string;
    const head = html.slice(0, html.search(/<\/head>/i));
    assert.ok(head.includes('<script async src="https://www.googletagmanager.com/gtag/js?id=G-8K2XQ7R1PD"></script>'), `GA4 in the head of ${f.path}`);
    assert.ok(head.includes("gtag('config','G-8K2XQ7R1PD')"), f.path);
    assert.ok(head.includes("fbq('init','1234567890123456');fbq('track','PageView')"), `pixel in the head of ${f.path}`);
  }
  // Only what's set is added, and anything that isn't an ID is dropped rather than written into a script.
  const gaOnly = (await build({ ga4: 'G-8K2XQ7R1PD', metaPixel: '' })).files.find((f) => f.path === 'index.html')!.body as string;
  assert.match(gaOnly, /googletagmanager/);
  assert.doesNotMatch(gaOnly, /fbevents/);
  const hostile = (await build({ ga4: "G-1');alert(1);('", metaPixel: '1;alert(1)' })).files.find((f) => f.path === 'index.html')!.body as string;
  assert.doesNotMatch(hostile, /googletagmanager|fbevents|alert\(1\)/);
  assert.equal(analyticsTags(undefined), '');
  // The editor and previews render pages with ThemeRenderer, which never adds them.
  const preview = await new ThemeRenderer(text, data, { assetUrl: (p) => `/${p}`, designMode: true }).renderPage({ template: 'index', path: '/' });
  assert.doesNotMatch(preview.html, /googletagmanager|fbevents/);
});

test('blank theme passes check and renders', async () => {
  const files = blankTheme();
  assert.deepEqual(checkTheme(files).filter((i) => i.severity === 'error'), []);
  const out = await new ThemeRenderer(files, data, { assetUrl: (p) => `/${p}` }).renderPage({ template: 'tour', path: '/tours/x', tour: data.tours[0] });
  assert.deepEqual(out.issues, []);
  assert.match(out.html, /makana-book tour="sunset"/);
});

test('theme check catches broken files', () => {
  const files = new Map([
    ['layout/theme.liquid', '<html>{% if x %}</html>'],
    ['templates/index.json', '{"sections":{"a":{"type":"missing"}},"order":["a","b"]}'],
    ['sections/bad.liquid', '<img src="x">{% schema %}{"name":"Bad","settings":[{"type":"select","id":"s","label":"S","options":[{"value":"a","label":"A"}],"default":"z"},{"type":"wat","id":"w"}]}{% endschema %}'],
    ['sections/filter.liquid', '{{ x | not_a_filter }}'],
    ['config/settings_schema.json', '[']
  ]);
  const issues = checkTheme(files);
  const has = (check: string, file: string) => issues.some((i) => i.check === check && i.file === file);
  assert.ok(has('liquid-syntax', 'layout/theme.liquid'));
  assert.ok(has('liquid-syntax', 'sections/filter.liquid'));
  assert.ok(has('missing-section', 'templates/index.json'));
  assert.ok(has('template', 'templates/index.json'));
  assert.ok(has('schema', 'sections/bad.liquid'));
  assert.ok(has('img-alt', 'sections/bad.liquid'));
  assert.ok(has('json-syntax', 'config/settings_schema.json'));
});

test('page presets and section presets', async () => {
  const { text } = await loadLibraryTheme('harbor');
  const t = presetTemplate(text, 'landing', 'Summer specials');
  assert.equal(t.order.length, 5);
  const hero = t.sections[t.order[0]];
  assert.equal(hero.type, 'hero');
  assert.equal(hero.settings!.heading, 'Summer specials');
  assert.equal(hero.block_order!.length, 1);
  const trust = sectionFromSchema(text, 'trust-bar')!;
  assert.equal(trust.block_order!.length, 4);
});

test('zip round trip strips a top folder and rejects bad paths', () => {
  const zip = zipTheme([
    { path: 'my-theme/layout/theme.liquid', data: 'x' },
    { path: 'my-theme/sections/a.liquid', data: 'y' },
    { path: 'my-theme/../evil.txt', data: 'z' },
    { path: 'my-theme/.git/config', data: 'z' }
  ]);
  const { entries, skipped } = unzipTheme(zip);
  assert.deepEqual(entries.map((e) => e.path).sort(), ['layout/theme.liquid', 'sections/a.liquid']);
  assert.equal(skipped.length, 2);
});

test('theme preview: Harbor’s colours and hero art, then saved settings win', async () => {
  const { text } = await loadLibraryTheme('harbor');
  assert.deepEqual(themePreview(text), { brand: '#0f3b4c', accent: '#ff7a59', scene: 'sunset', image: null });

  const files = new Map(text);
  const schemes = { light: { name: 'Light', settings: { background: '#ffffff', text: '#111111', button: '#f2b632', link: '#173f5c' } }, deep: { name: 'Deep', settings: { background: '#173f5c', text: '#ffffff', button: '#f2b632', link: '#ffffff' } } };
  files.set('config/settings_data.json', JSON.stringify({ current: { color_schemes: schemes } }));
  const index = JSON.parse(text.get('templates/index.json')!);
  index.sections.hero.settings.placeholder = 'whale';
  files.set('templates/index.json', JSON.stringify(index));
  assert.deepEqual(themePreview(files), { brand: '#173f5c', accent: '#f2b632', scene: 'whale', image: null });

  index.sections.hero.settings.image = { src: '/media/hero.jpg', alt: '' };
  files.set('templates/index.json', JSON.stringify(index));
  assert.equal(themePreview(files).image, '/media/hero.jpg');

  // A broken file gives the defaults instead of throwing.
  files.set('config/settings_data.json', '{ nope');
  files.set('templates/index.json', '{ nope');
  assert.deepEqual(themePreview(files), { ...PREVIEW_DEFAULTS, brand: '#0f3b4c', accent: '#ff7a59' });
});
