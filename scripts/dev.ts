/**
 * Local development: the API, sign-in and site edge in one process on :8787, plus the dashboard
 * (Vite) on :5173. Data lives in .data/ (run "npm run seed" first).
 *   http://localhost:8787/v1/...          API
 *   http://localhost:8787/v1/auth/...     sign-in
 *   http://localhost:8787/content/...     uploaded media
 *   http://<site>.localhost:8787/         published sites
 */
import { serve } from '@hono/node-server';
import { spawn } from 'node:child_process';
import { contentTypeFor, platformFromEnv } from '@makana/platform';
import { createApi, runJobs } from '@makana/api';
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

serve(
  {
    port,
    fetch: (req) => {
      const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '');
      if (host.endsWith('.localhost')) return edge.fetch(req);
      const path = new URL(req.url).pathname;
      if (path.startsWith('/v1/auth/')) return auth.fetch(req);
      if (path.startsWith('/content/')) return content(req);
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
      })
      .catch((e) => console.error('jobs:', e));
  setTimeout(tick, 5_000);
  setInterval(tick, 60_000).unref();
}

if (!process.argv.includes('--no-dashboard')) {
  const vite = spawn('npm', ['run', 'dev', '-w', '@makana/dashboard'], { stdio: 'inherit', env: { ...process.env, VITE_API_URL: `http://localhost:${port}` } });
  const stop = () => {
    vite.kill();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
