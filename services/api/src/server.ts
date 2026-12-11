/** Cloud Run entry point for the API. */
import { serve } from '@hono/node-server';
import { platformFromEnv } from '@makana/platform';
import { createApi } from './app.ts';

const p = await platformFromEnv();
if (p.config.env === 'prod') {
  if (p.config.previewSecret.length < 32) throw new Error('PREVIEW_SECRET must be set to at least 32 random characters');
  if (!process.env.SENDGRID_API_KEY) throw new Error('SENDGRID_API_KEY is required to email invitations');
}
const origins = (process.env.DASHBOARD_ORIGINS ?? p.config.dashboardUrl).split(',').map((s) => s.trim());
const app = createApi(p, { origins });
const port = Number(process.env.PORT ?? 8080);
serve({ fetch: app.fetch, port }, () => console.log(`api listening on :${port}`));
// Cloud Run sends SIGTERM and allows 10 seconds before stopping the instance: write the visits counted in memory.
process.on('SIGTERM', () => {
  app
    .flushVisits()
    .catch((e) => console.error('visits:', e))
    .finally(() => process.exit(0));
});
