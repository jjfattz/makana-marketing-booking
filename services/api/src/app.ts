/** The Makana API: one Hono app, mounted at /v1 behind API Gateway in production. */
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import type { Platform } from '@makana/platform';
import { HttpError, authenticate, type Env } from './lib.ts';
import { runJobs } from './jobs.ts';
import { ThemeStore } from './theme-store.ts';
import { accountRoutes } from './routes/account.ts';
import { catalogRoutes } from './routes/catalog.ts';
import { siteRoutes } from './routes/sites.ts';
import { themeRoutes } from './routes/themes.ts';
import { publicRoutes } from './routes/public.ts';
import { sellRoutes } from './routes/sell.ts';
import { growRoutes } from './routes/grow.ts';
import { settingsRoutes } from './routes/settings.ts';
import { hqRoutes } from './routes/hq.ts';
import { metrics } from './metrics.ts';
import { VisitCounter } from './visits.ts';

export { ThemeStore };
export { createSite, publishSite, siteData } from './sites.ts';
export { userForEmail, addMember } from './routes/account.ts';
export { createAccount } from './routes/hq.ts';
export { provisionAccount } from './provision.ts';
export { connectedRef } from './connect.ts';
export * as billing from './billing.ts';
export * as booking from './booking.ts';
export { P, type HostRecord } from './lib.ts';
export { VisitCounter } from './visits.ts';

export function createApi(p: Platform, opts: { origins?: string[]; store?: ThemeStore; visits?: VisitCounter } = {}) {
  const store = opts.store ?? new ThemeStore(p);
  const visits = opts.visits ?? new VisitCounter(p);
  const app = new Hono<Env>();

  app.onError((err, c) => {
    const status = (err as HttpError).status ?? (err as { status?: number }).status ?? 500;
    if (status >= 500) console.error(err);
    const message = status >= 500 ? 'Something went wrong on our side. Try again in a moment.' : err.message;
    return c.json({ error: { message, details: (err as HttpError).details } }, status as 400);
  });
  app.notFound((c) => c.json({ error: { message: 'Not found' } }, 404));

  app.use('*', secureHeaders({ crossOriginResourcePolicy: 'cross-origin', xFrameOptions: false, contentSecurityPolicy: undefined }));
  const dashboardCors = cors({ origin: opts.origins ?? [p.config.dashboardUrl], allowHeaders: ['authorization', 'content-type'], allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], maxAge: 600 });
  // Guest booking and visit beacons come from customer websites on any domain; their routes set their own CORS headers.
  app.use('/v1/*', (c, next) => (c.req.path.startsWith('/v1/book/') || c.req.path.startsWith('/v1/visit/') || c.req.path === '/v1/embed.js' ? next() : dashboardCors(c, next)));
  app.use('/v1/*', bodyLimit({ maxSize: 32 * 1024 * 1024, onError: (c) => c.json({ error: { message: 'That upload is too large' } }, 413) }));

  app.use('/v1/*', async (c, next) => {
    const t = performance.now();
    await next();
    metrics.record(performance.now() - t, c.res.status);
  });
  app.get('/healthz', (c) => c.json({ ok: true }));
  // Cloud Scheduler runs reminders, link expiry and daily summaries here. API Gateway never forwards /internal,
  // and Cloud Run lets only the scheduler's and the gateway's identities in, so this is reachable only by the scheduler.
  app.post('/internal/jobs', async (c) => {
    if (process.env.JOBS_ENABLED !== '1') return c.json({ error: { message: 'Not found' } }, 404);
    const done = await runJobs(p);
    await visits.flush();
    return c.json(done);
  });
  app.route('/', publicRoutes(p, store, visits));

  const v1 = new Hono<Env>();
  v1.use('*', authenticate(p));
  v1.route('/', accountRoutes(p));
  v1.route('/accounts/:a', catalogRoutes(p));
  v1.route('/accounts/:a', siteRoutes(p, store));
  v1.route('/accounts/:a', themeRoutes(p, store));
  v1.route('/accounts/:a', sellRoutes(p));
  v1.route('/accounts/:a', growRoutes(p));
  v1.route('/accounts/:a', settingsRoutes(p));
  v1.route('/', hqRoutes(p, store));
  app.route('/v1', v1);
  /** Writes the visits counted in memory; call before the process exits. */
  return Object.assign(app, { flushVisits: () => visits.flush() });
}
export { runJobs } from './jobs.ts';
