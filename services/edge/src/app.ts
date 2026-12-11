/**
 * The site edge: serves published customer sites from storage by host name. Runs on Cloud Run
 * behind the global load balancer, with Cloud CDN caching in front.
 *   host -> hosts/<host> (account, site, live version) -> <site>/v<version>/<path>
 * The bare site domain (makana.marketing, and its www) belongs to no business: it redirects to Makana's website.
 */
import { Hono } from 'hono';
import { contentTypeFor, type Platform } from '@makana/platform';

interface HostRecord {
  accountId: string;
  siteId: string;
  version: number | null;
  primary: string;
  /** Force HTTPS: redirect http:// requests. Missing means yes. */
  https?: boolean;
  /** Send Strict-Transport-Security. Missing means yes. */
  hsts?: boolean;
}

const PAGE = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.6 system-ui,sans-serif;color:#18181b;background:#fafafa}main{max-width:440px;padding:24px;text-align:center}h1{font-size:22px;margin:0 0 8px}p{color:#6b6b74;margin:0}</style></head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;

export function createEdge(p: Platform, opts: { cacheMs?: number } = {}) {
  const app = new Hono();
  const ttl = opts.cacheMs ?? 30_000;
  const hosts = new Map<string, { rec: HostRecord | null; until: number }>();
  const redirects = new Map<string, Record<string, string>>();

  /** Locally, http://<handle>.localhost:<port> serves <handle>.<site domain>. */
  const canonicalHost = (raw: string) => {
    const host = raw.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
    if (p.config.env !== 'prod' && host.endsWith('.localhost')) return `${host.slice(0, -'.localhost'.length)}.${p.config.siteDomain}`;
    return host;
  };

  const lookup = async (host: string): Promise<HostRecord | null> => {
    const hit = hosts.get(host);
    if (hit && hit.until > Date.now()) return hit.rec;
    const rec = await p.db.get<HostRecord>(`hosts/${host}`);
    if (hosts.size > 50_000) hosts.clear();
    hosts.set(host, { rec, until: Date.now() + ttl });
    return rec;
  };

  const redirectTable = async (rec: HostRecord): Promise<Record<string, string>> => {
    const key = `${rec.siteId}/v${rec.version}`;
    let t = redirects.get(key);
    if (!t) {
      const buf = await p.sites.get(`${key}/_makana/redirects.json`);
      try {
        t = buf ? JSON.parse(buf.toString('utf8')) : {};
      } catch {
        t = {};
      }
      if (redirects.size > 5000) redirects.clear();
      redirects.set(key, t!);
    }
    return t!;
  };

  const headers = (path: string, hsts: boolean, extra: Record<string, string> = {}) => ({
    'content-type': contentTypeFor(path),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    ...(hsts ? { 'strict-transport-security': 'max-age=31536000' } : {}),
    ...extra
  });

  app.get('/healthz', (c) => c.json({ ok: true }));

  app.on(['GET', 'HEAD'], '*', async (c) => {
    const host = canonicalHost(c.req.header('host') ?? '');
    const url = new URL(c.req.url);
    if (host === p.config.siteDomain || host === `www.${p.config.siteDomain}`) return c.redirect(p.config.websiteUrl, 301);
    const rec = await lookup(host);
    if (!rec) return c.html(PAGE('No site here yet', 'There’s no Makana site at this address.'), 404);
    if (rec.version == null) return c.html(PAGE('Coming soon', 'This site hasn’t been published yet.'), 404);

    const prod = p.config.env === 'prod';
    // The load balancer sends http:// requests here too, marked with X-Forwarded-Proto.
    const https = rec.https !== false;
    const plain = (c.req.header('x-forwarded-proto') ?? 'https') === 'http';
    if (prod && https && plain) return c.redirect(`https://${host}${url.pathname}${url.search}`, 301);
    if (prod && rec.primary && host !== rec.primary) {
      return c.redirect(`${plain && !https ? 'http' : 'https'}://${rec.primary}${url.pathname}${url.search}`, 301);
    }
    const hsts = prod && https && rec.hsts !== false && !plain;
    let path: string;
    try {
      path = decodeURIComponent(url.pathname).replace(/\/{2,}/g, '/');
    } catch {
      return c.text('Bad request', 400);
    }
    if (path.split('/').some((s) => s === '..' || s.startsWith('.'))) return c.text('Not found', 404);
    if (path.startsWith('/_makana/')) return c.text('Not found', 404);

    const table = await redirectTable(rec);
    const bare = path.length > 1 ? path.replace(/\/$/, '') : path;
    if (table[bare]) return c.redirect(table[bare] + url.search, 301);
    if (path.length > 1 && path.endsWith('/')) return c.redirect(bare + url.search, 301);

    const base = `${rec.siteId}/v${rec.version}`;
    const last = bare.split('/').pop() ?? '';
    const file = /\.[a-z0-9]+$/i.test(last) ? bare.slice(1) : bare === '/' ? 'index.html' : `${bare.slice(1)}/index.html`;
    const body = await p.sites.get(`${base}/${file}`);
    const isAsset = file.startsWith('assets/');
    if (body) {
      return new Response(c.req.method === 'HEAD' ? null : new Uint8Array(body), {
        headers: headers(file, hsts, { 'cache-control': isAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=60, s-maxage=300' })
      });
    }
    const nf = await p.sites.get(`${base}/404.html`);
    return new Response(nf ? new Uint8Array(nf) : PAGE('Page not found', 'We couldn’t find that page.'), {
      status: 404,
      headers: headers('404.html', hsts, { 'cache-control': 'public, max-age=60' })
    });
  });

  /** Lets the API drop cached host records after a publish (same instance in development). */
  const forget = (host?: string) => (host ? hosts.delete(host) : hosts.clear());
  return Object.assign(app, { forget });
}
