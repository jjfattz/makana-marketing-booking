/**
 * Checks Makana's public website (apps/website, #31): every page is complete, every link between pages and every
 * makanamarketing.com link elsewhere in the product lands on a real page, the Harbor docs list every theme setting
 * and section setting, and the load balancer's redirects match the local preview's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WEBSITE_DIR, WEBSITE_REDIRECTS, websiteFile } from '../website.ts';
import { extractSchema } from '../../packages/themes/src/schema.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MAIN = 'https://makanamarketing.com';
const APP = 'https://app.makanamarketing.com';

function walk(dir: string, keep: (f: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, keep, out);
    else if (keep(full)) out.push(full);
  }
  return out;
}

/** Every page with the URL path it's served at ("/help" for help/index.html). */
const pages = walk(WEBSITE_DIR, (f) => f.endsWith('.html')).map((file) => {
  const rel = relative(WEBSITE_DIR, file).split(sep).join('/');
  const path = rel === 'index.html' ? '/' : `/${rel.replace(/\/?index\.html$/, '')}`;
  return { file, rel, path, html: readFileSync(file, 'utf8') };
});
const page = (path: string) => pages.find((p) => p.path === path)!;
const ids = (html: string) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

test('the pages the product links to exist', () => {
  for (const path of ['/', '/help', '/support', '/docs/themes/harbor', '/privacy', '/terms', '/404.html']) assert.ok(page(path), `missing page ${path}`);
});

test('every page has a title, description, stylesheet, header and footer', () => {
  for (const p of pages) {
    assert.match(p.html, /^<!doctype html>\n<html lang="en">/, p.rel);
    assert.match(p.html, /<meta name="viewport" content="width=device-width, initial-scale=1">/, p.rel);
    assert.equal(p.html.match(/<title>[^<]+<\/title>/g)?.length, 1, `${p.rel}: one <title>`);
    assert.match(p.html, /<meta name="description" content="[^"]{20,}">/, p.rel);
    assert.match(p.html, /<link rel="stylesheet" href="\/site\.css">/, p.rel);
    assert.match(p.html, /<header class="top">/, p.rel);
    for (const link of ['/privacy', '/terms', '/help', '/support']) assert.ok(p.html.includes(`<a href="${link}">`), `${p.rel}: footer links to ${link}`);
    assert.equal(p.html.match(/<h1>/g)?.length, 1, `${p.rel}: one <h1>`);
    if (p.path !== '/404.html') assert.ok(p.html.includes(`<link rel="canonical" href="${MAIN}${p.path === '/' ? '/' : p.path}">`), `${p.rel}: canonical URL`);
  }
});

test('every link between pages lands on a file, an anchor on the page, or a dashboard redirect', () => {
  for (const p of pages) {
    for (const [, url] of p.html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|mailto:)/.test(url)) continue;
      const [path, hash] = decode(url).split('#');
      if (!path) {
        assert.ok(ids(p.html).has(hash), `${p.rel}: no #${hash} on the page`);
        continue;
      }
      assert.ok(path.startsWith('/'), `${p.rel}: ${url} should be root-relative so it works from any page, the 404 page included`);
      if (Object.hasOwn(WEBSITE_REDIRECTS, path)) continue;
      const file = websiteFile(path);
      assert.ok(file, `${p.rel}: ${url} has no file`);
      if (hash) assert.ok(ids(readFileSync(file, 'utf8')).has(hash), `${p.rel}: ${url}, no #${hash} there`);
    }
  }
});

test('links to the dashboard go to its sign-in and request-access pages', () => {
  const home = page('/').html;
  assert.ok(home.includes(`href="${APP}/request-access"`));
  assert.ok(home.includes(`href="${APP}/"`));
  for (const p of pages) for (const [, url] of p.html.matchAll(/href="(https:\/\/app\.makanamarketing\.com[^"]*)"/g)) assert.ok([`${APP}/`, `${APP}/request-access`].includes(url), `${p.rel}: ${url}`);
});

test('every makanamarketing.com link in the product lands on a page', () => {
  const sources = ['apps/dashboard/src', 'packages', 'services']
    .flatMap((d) => walk(join(ROOT, d), (f) => /\.(tsx?|js|json|liquid)$/.test(f) && !f.includes(`${sep}test${sep}`)));
  const found = new Set<string>();
  for (const f of sources)
    for (const [, path] of readFileSync(f, 'utf8').matchAll(/https:\/\/makanamarketing\.com(\/[\w\-./]*)?/g)) found.add(path || '/');
  for (const need of ['/help', '/support', '/docs/themes/harbor']) assert.ok(found.has(need), `expected the product to link to ${need}`);
  for (const path of found) assert.ok(websiteFile(path) || Object.hasOwn(WEBSITE_REDIRECTS, path), `the product links to ${MAIN}${path}, which has no page`);
});

test('the sitemap lists every page but the 404 page', () => {
  const sitemap = readFileSync(join(WEBSITE_DIR, 'sitemap.xml'), 'utf8');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(MAIN, '') || '/');
  assert.deepEqual(locs.sort(), pages.filter((p) => p.path !== '/404.html').map((p) => p.path).sort());
  assert.ok(readFileSync(join(WEBSITE_DIR, 'robots.txt'), 'utf8').includes(`Sitemap: ${MAIN}/sitemap.xml`));
});

test('the Harbor docs list every theme setting, section and section setting', () => {
  const docs = decode(page('/docs/themes/harbor').html);
  const harbor = join(ROOT, 'packages/themes/harbor');
  const schema = JSON.parse(readFileSync(join(harbor, 'config/settings_schema.json'), 'utf8')) as { name: string; theme_documentation_url?: string; theme_support_url?: string; settings?: { type: string; label?: string }[] }[];
  assert.equal(schema[0].theme_documentation_url, `${MAIN}/docs/themes/harbor`);
  for (const group of schema.slice(1)) {
    assert.ok(docs.includes(`<h3>${group.name}</h3>`), `theme settings group ${group.name}`);
    for (const s of group.settings ?? []) if (s.label) assert.ok(docs.includes(`<strong>${s.label}</strong>`), `theme setting "${s.label}"`);
  }
  const common = new Set(['Colour scheme', 'Space above', 'Space below', 'Show on']);
  for (const name of readdirSync(join(harbor, 'sections')).filter((f) => f.endsWith('.liquid'))) {
    const s = extractSchema(readFileSync(join(harbor, 'sections', name), 'utf8')).schema as { name: string; settings?: { type: string; label?: string }[] } | null;
    assert.ok(s, `${name} has a schema`);
    const row = docs.match(new RegExp(`<tr><td>${s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</td>.*?</tr>`))?.[0];
    assert.ok(row, `section "${s.name}" (${name}) has a row in the docs`);
    for (const set of s.settings ?? []) {
      if (!set.label || set.type === 'header' || set.type === 'paragraph' || common.has(set.label)) continue;
      const label = set.label.replace(/\s*\(.*\)$/, '');
      assert.ok(row.includes(label), `section "${s.name}": setting "${label}" is missing from its row`);
    }
  }
});

test("the load balancer's website redirects match the local preview", () => {
  const lb = readFileSync(join(ROOT, 'infra/terraform/lb.tf'), 'utf8');
  const matcher = lb.slice(lb.indexOf('name            = "website"'), lb.indexOf('name = "www-website"'));
  const paths = [...matcher.matchAll(/paths = \[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  assert.deepEqual(paths.sort(), Object.keys(WEBSITE_REDIRECTS).sort());
  assert.match(lb, /domains\s+= \[var\.main_domain, "www\.\$\{var\.main_domain\}"/, 'the certificate covers the main domain and its www');
});

test('the preview never serves files outside apps/website', () => {
  assert.equal(websiteFile('/../package.json'), null);
  assert.equal(websiteFile('/%2e%2e/package.json'), null);
  assert.equal(websiteFile('/nope'), null);
  assert.ok(websiteFile('/help')?.endsWith(`help${sep}index.html`));
  assert.ok(websiteFile('/help/')?.endsWith(`help${sep}index.html`));
});
