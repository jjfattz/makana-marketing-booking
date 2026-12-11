/** Cloud Run entry point for the sign-in service. */
import { serve } from '@hono/node-server';
import { platformFromEnv } from '@makana/platform';
import { createAuth } from './app.ts';

const p = await platformFromEnv();
const secret = process.env.AUTH_CODE_SECRET ?? (p.config.env === 'prod' ? '' : 'makana-local-code-secret');
if (!secret) throw new Error('AUTH_CODE_SECRET is required');
if (p.config.env === 'prod' && !process.env.SENDGRID_API_KEY) throw new Error('SENDGRID_API_KEY is required to email sign-in codes');
const app = createAuth(p, {
  secret,
  origins: (process.env.DASHBOARD_ORIGINS ?? p.config.dashboardUrl).split(',').map((s) => s.trim()),
  templateId: process.env.SENDGRID_SIGNIN_TEMPLATE || undefined
});
const port = Number(process.env.PORT ?? 8080);
serve({ fetch: app.fetch, port }, () => console.log(`auth listening on :${port}`));
