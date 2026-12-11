/**
 * Local development: the API, sign-in and site edge in one process on :8787, plus the dashboard
 * (Vite) on :5173. Data lives in .data/ (run "npm run seed" first).
 *   http://localhost:8787/v1/...          API
 *   http://localhost:8787/v1/auth/...     sign-in
 *   http://localhost:8787/content/...     uploaded media
 *   http://<site>.localhost:8787/         published sites
 *   POST http://localhost:8787/dev/dns    {"host":"example.com"} adds the DNS records a connected domain asks for, as
 *                                         if its owner had added them (local DNS only; see LocalDns)
 */
import { serve } from '@hono/node-server';
import { spawn } from 'node:child_process';
import { LocalDns, contentTypeFor, platformFromEnv } from '@makana/platform';
import type { Site } from '@makana/core';
import { createApi, runJobs, P } from '@makana/api';
import { createAuth } from '@makana/auth';
import { createEdge } from '@makana/edge';

const p = await platformFromEnv();
const port = Number(process.env.PORT ?? 8787);
const api = createApi(p, { origins: [p.config.dashboardUrl, 'http://127.0.0.1:5173'] });
const auth = createAuth(p, { secret: 'makana-local-code-secret', origins: [p.config.dashboardUrl, 'http://127.0.0.1:5173'], limits: { email: 30, ip: 300 } });
const edge = createEdge(p, { cacheMs: 0 });

async function content(req: Request) {
  const key = decodeURIComponent(new URL(req.url).pathname.slice('/content/'.length));
  const buf = key.includes('..') ? null : await p.content.get(key);
  if (!buf) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(buf), {
    headers: { 'content-type': contentTypeFor(key), 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff', ...(key.endsWith('.svg') ? { 'content-security-policy': "script-src 'none'" } : {}) }
  });
}

/** Local stand-in for the business adding records at their registrar. */
async function devDns(req: Request) {
  if (!(p.dns instanceof LocalDns)) return Response.json({ error: 'DEV_DNS=system looks up real DNS; add the records at your DNS provider.' }, { status: 400 });
  const { host } = (await req.json().catch(() => ({}))) as { host?: string };
  const found: string[] = [];
  for (const acct of await p.db.list<{ id: string }>('accounts'))
    for (const site of await p.db.list<Site>(P.sites(acct.id)))
      for (const d of site.domains)
        if (!d.managed && (!host || d.host === host || d.host === `www.${host}`))
          for (const r of d.records ?? []) {
            if (!r.value) continue;
            const key = ({ A: 'a', AAAA: 'aaaa', CNAME: 'cname', TXT: 'txt' } as const)[r.type];
            const cur = await p.dns.lookup(r.name);
            await p.dns.set(r.name, { [key]: [...new Set([...cur[key], r.value])] });
            found.push(`${r.type} ${r.name} ${r.value}`);
          }
  return Response.json({ added: found, next: 'Use Check again on the Domains & SSL tab, or wait for the next job run (every minute).' });
}

serve(
  {
    port,
    fetch: (req) => {
      const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '');
      if (host.endsWith('.localhost')) return edge.fetch(req);
      const path = new URL(req.url).pathname;
      if (path.startsWith('/v1/auth/')) return auth.fetch(req);
      if (path.startsWith('/content/')) return content(req);
      if (path === '/dev/dns' && req.method === 'POST') return devDns(req);
      return api.fetch(req);
    }
  },
  () => console.log(`\n  API, sign-in and sites on http://localhost:${port}\n  Sites at http://<handle>.localhost:${port}\n`)
);

// Reminders, expired payment links and daily summaries, as Cloud Scheduler does in production.
if (!process.argv.includes('--no-jobs')) {
  const tick = () =>
    runJobs(p)
      .then((n) => {
        if (n.reminders + n.thanks + n.expired + n.summaries) console.log(`  jobs: ${n.reminders} reminders, ${n.thanks} thank-yous, ${n.expired} expired links, ${n.summaries} summaries`);
        if (n.published) console.log(`  jobs: ${n.published} ${n.published === 1 ? 'website' : 'websites'} published with catalog changes`);
      })
      .catch((e) => console.error('jobs:', e));
  setTimeout(tick, 5_000);
  setInterval(tick, 60_000).unref();
}

const vite = process.argv.includes('--no-dashboard')
  ? null
  : spawn('npm', ['run', 'dev', '-w', '@makana/dashboard'], { stdio: 'inherit', env: { ...process.env, VITE_API_URL: `http://localhost:${port}` } });
// Visits are counted in memory and written every 15 seconds: write the rest before exiting.
const stop = () => {
  vite?.kill();
  api
    .flushVisits()
    .catch((e) => console.error('visits:', e))
    .finally(() => {
      (p.db as { flush?: () => void }).flush?.();
      process.exit(0);
    });
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
