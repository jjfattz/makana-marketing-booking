/**
 * Public routes, no sign-in: theme assets for previews, shareable preview links, form posts and visit
 * beacons from published sites.
 */
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { AccessRequest, dayIn, newId, nowIso, type Account, type Category, type Page, type Site, type Theme, type Tour } from '@makana/core';
import { clientIp, contentTypeFor, type Platform } from '@makana/platform';
import { ThemeRenderer, categoryUrl, tourUrl } from '@makana/themes';
import { P, badRequest, notFound, readToken } from '../lib.ts';
import { componentsUrl, siteData } from '../sites.ts';
import type { ThemeStore } from '../theme-store.ts';
import { assetToken } from './themes.ts';
import { checkRequest } from './hq.ts';
import { payRoutes } from './pay.ts';
import { bookRoutes } from './book.ts';
import { stripeRoutes } from './stripe.ts';
import { hostOfOrigin, isBot, pagePath, type VisitCounter } from '../visits.ts';

type Tok = { a: string; s: string; t: string; k: string };

/** Simple fixed-window limiter per key (per instance). */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; until: number }>();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.until < now) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { n: 1, until: now + windowMs });
      return true;
    }
    h.n++;
    return h.n <= max;
  };
}

export function publicRoutes(p: Platform, store: ThemeStore, visits: VisitCounter) {
  const r = new Hono();
  const hostOf = hostOfOrigin(p);
  const zones = new Map<string, { tz: string | null; until: number }>();
  const timezoneOf = async (a: string) => {
    const hit = zones.get(a);
    if (hit && hit.until > Date.now()) return hit.tz;
    const tz = (await p.db.get<Account>(P.account(a)))?.timezone ?? null;
    if (zones.size > 20_000) zones.clear();
    zones.set(a, { tz, until: Date.now() + 5 * 60_000 });
    return tz;
  };
  const formLimit = limiter(10, 60_000);
  const requestLimit = limiter(5, 60 * 60_000);
  const visitLimit = limiter(120, 60_000);
  r.route('/', payRoutes(p));
  r.route('/', bookRoutes(p));
  r.route('/', stripeRoutes(p));

  /** Theme files for previews: /v1/theme-assets/<token>/assets/theme.css */
  r.get('/v1/theme-assets/:token/*', async (c) => {
    const tok = readToken<Tok>(p.config.previewSecret, c.req.param('token'));
    if (!tok) throw notFound('This preview link has expired');
    const path = decodeURIComponent(c.req.path.split('/').slice(4).join('/'));
    const theme = await p.db.get<Theme>(P.theme(tok.a, tok.s, tok.t));
    if (!theme) throw notFound('Theme not found');
    const buf = await store.readRaw(tok.a, theme, path);
    if (!buf) throw notFound(`${path} not found`);
    return new Response(new Uint8Array(buf), {
      headers: {
        'content-type': contentTypeFor(path),
        'cache-control': 'private, max-age=300',
        'x-content-type-options': 'nosniff',
        'access-control-allow-origin': '*',
        ...(path.endsWith('.svg') ? { 'content-security-policy': "script-src 'none'" } : {})
      }
    });
  });

  /** A shareable preview of an unpublished theme, rendered on request: /preview/<token>/tours/x */
  r.get('/preview/:token/*', async (c) => {
    const tok = readToken<Tok>(p.config.previewSecret, c.req.param('token'));
    if (!tok || tok.k !== 'preview') return c.html('<h1>This preview link has expired</h1><p>Ask for a new link from the Makana dashboard.</p>', 404);
    const [account, site, theme] = await p.db.getMany<any>([P.account(tok.a), P.site(tok.a, tok.s), P.theme(tok.a, tok.s, tok.t)]);
    if (!account || !site || !theme) return c.html('<h1>Preview not found</h1>', 404);
    const path = '/' + c.req.path.split('/').slice(3).join('/').replace(/\/+$/, '');
    const norm = path === '/' ? '/' : path;
    const [{ files }, data] = await Promise.all([store.load(tok.a, theme as Theme), siteData(p, account as Account, site as Site)]);
    const base = `/preview/${c.req.param('token')}`;
    const at = assetToken(p, tok.a, tok.s, tok.t, 7 * 86400);
    const renderer = new ThemeRenderer(files, data, {
      assetUrl: (x) => `${p.config.apiUrl}/v1/theme-assets/${at}/${x}?r=${(theme as Theme).rev}`,
      // Booking components show live availability; checkout stays off in previews.
      componentsUrl: componentsUrl(p, tok.a, tok.s, true)
    });
    let req: Parameters<ThemeRenderer['renderPage']>[0] | null = null;
    const pg = data.pages.find((x: Page) => x.path === norm);
    if (pg) req = { template: pg.template, path: norm, page: pg };
    const t = data.tours.find((x: Tour) => tourUrl(data.site, x) === norm);
    if (!req && t) req = { template: t.template || 'tour', path: norm, tour: t };
    const cat = data.categories.find((x: Category) => categoryUrl(data.site, x) === norm);
    if (!req && cat) req = { template: cat.template || 'category', path: norm, category: cat };
    const res = await renderer.renderPage(req ?? { template: '404', path: '/404' });
    // Keep navigation inside the preview, and mark it as a preview.
    const html = res.html
      .replace(/(href|action)="\/(?!\/)/g, `$1="${base}/`)
      .replace('</body>', `<div style="position:fixed;left:12px;bottom:12px;z-index:99999;padding:8px 12px;border-radius:10px;background:#18181b;color:#fff;font:600 12.5px/1.3 system-ui,sans-serif;box-shadow:0 8px 24px rgb(0 0 0 / .3)">Preview · ${(theme as Theme).name.replace(/[<>&]/g, '')} · not live</div></body>`);
    c.header('x-robots-tag', 'noindex');
    // Theme scripts run in an opaque origin here, never with the API's.
    c.header('content-security-policy', 'sandbox allow-scripts allow-forms allow-popups');
    c.header('cache-control', 'private, no-store');
    return c.html(html, req ? 200 : 404);
  });

  /** Form posts from published sites (newsletter, inquiry, contact). */
  r.use('/v1/forms/*', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'] }));
  r.post('/v1/forms/:a/:s/:type', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    if (!formLimit(`${ip}:${c.req.param('s')}`)) return c.json({ error: { message: 'Too many submissions. Try again in a minute.' } }, 429);
    const [account, site] = await p.db.getMany<any>([P.account(c.req.param('a')), P.site(c.req.param('a'), c.req.param('s'))]);
    if (!account || !site) throw notFound('Form not found');
    const type = c.req.param('type').replace(/[^a-z0-9-]/g, '').slice(0, 40);
    let fields: Record<string, string> = {};
    const ct = c.req.header('content-type') ?? '';
    if (ct.includes('application/json')) fields = await c.req.json();
    else {
      const form = await c.req.parseBody();
      for (const [k, v] of Object.entries(form)) if (typeof v === 'string') fields[k] = v;
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields).slice(0, 30)) if (k !== 'form_type' && /^[\w-]{1,40}$/.test(k)) clean[k] = String(v).slice(0, 5000);
    if (clean.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) throw badRequest('Enter a valid email address');
    if (!Object.keys(clean).length) throw badRequest('The form was empty');
    const id = newId(14);
    await p.db.set(P.submission(c.req.param('a'), id), { id, siteId: c.req.param('s'), type, fields: clean, ip, createdAt: nowIso() });
    return c.json({ ok: true }, 201);
  });

  /** The public "request a Makana account" form. */
  r.use('/v1/request-access', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'] }));
  r.post('/v1/request-access', async (c) => {
    const ip = clientIp(c.req.header('x-forwarded-for'));
    if (!requestLimit(ip)) return c.json({ error: { message: 'Too many requests from this network. Try again later.' } }, 429);
    const parsed = AccessRequest.pick({ business: true, name: true, email: true, phone: true, type: true, location: true, website: true, volume: true, current: true, sells: true }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw badRequest(parsed.error.issues.map((i) => `${i.path.join('.') || 'form'}: ${i.message}`).join('; '));
    const at = nowIso();
    const b = parsed.data;
    const req: AccessRequest = { ...b, id: newId(10), status: 'new', checks: await checkRequest(b), note: '', accountId: '', createdAt: at, updatedAt: at };
    await p.db.set(P.request(req.id), req);
    return c.json({ ok: true }, 201);
  });

  /** One page view on a published site: the beacon `buildSite` adds to every page, with ?p=<path>. See visits.ts. */
  r.use('/v1/visit/*', cors({ origin: '*', allowMethods: ['POST', 'OPTIONS'] }));
  r.post('/v1/visit/:a/:s', async (c) => {
    const a = c.req.param('a');
    const s = c.req.param('s');
    const ip = clientIp(c.req.header('x-forwarded-for'));
    if (isBot(c.req.header('user-agent')) || !visitLimit(`${ip}:${s}`)) return c.body(null, 204);
    // Only pages served from one of the site's own live hosts count: not previews, not copies of the page elsewhere.
    const host = await hostOf(c.req.header('origin'));
    if (!host || host.accountId !== a || host.siteId !== s || host.version == null) return c.body(null, 204);
    const tz = await timezoneOf(a);
    if (!tz) return c.body(null, 204);
    visits.add(a, s, dayIn(tz), pagePath(c.req.query('p')));
    if (visits.due) await visits.flush();
    return c.body(null, 204);
  });

  return r;
}

